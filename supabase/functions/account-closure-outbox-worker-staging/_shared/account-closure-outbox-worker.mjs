import { cancelPayPalSandboxSubscription } from "./paypal-sandbox-cancellation.mjs";
import {
  ACCOUNT_CLOSURE_DESTINATIONS,
  ACCOUNT_DATA_LIFECYCLE_INVENTORY_VERSION,
  PROCESSOR_DISPOSITION_TARGETS,
} from "../../_shared/account-data-lifecycle-inventory-v1.mjs";
/**
 * Staging-only account-closure outbox executor.
 *
 * Claims durable jobs with a lease, executes only narrowly implemented
 * operations, records hash-bound evidence, and retries unsupported provider
 * work. GoTrue deletion is permitted only for a reserved synthetic identity
 * after a hash-bound closure receipt and subject-reference detachment.
 */
const STAGING_PROJECT_REF = "vtxgzbpywzfsxuqrbcfn";
const MAX_BODY_BYTES = 4096;
const MAX_TASKS = 10;
const WORKER_REF = () => "worker_" + crypto.randomUUID().replaceAll("-", "");
const ACTOR_REF = () => "actor_" + crypto.randomUUID().replaceAll("-", "");

function projectRef(url) {
  try {
    const match = new URL(url).hostname.match(/^([a-z0-9]+)\.supabase\.co$/i);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

function secureEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function rows(data) {
  if (Array.isArray(data)) return data;
  return isRecord(data) ? [data] : [];
}

function response(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Cache-Control": "no-store",
      "Content-Type": "application/json; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

async function readBody(request) {
  const reader = request.body?.getReader();
  if (!reader) return "";
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY_BYTES) {
        await reader.cancel().catch(() => {});
        throw new Error("request_too_large");
      }
      chunks.push(value);
    }
  } finally {
    try { reader.releaseLock(); } catch { /* Ignore release errors. */ }
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

function normalizeRpcError(error, fallback = "database_operation_failed") {
  const text = String(error?.message || error?.code || "").toLowerCase();
  if (text.includes("another_closure_request_is_open")) return "another_closure_request_is_open";
  if (text.includes("verified_closure_receipt_required")) return "closure_receipt_required";
  if (text.includes("synthetic_staging_identity_required")) return "synthetic_identity_required";
  if (text.includes("outbox_lease_not_owned")) return "outbox_lease_lost";
  return fallback;
}

function isUserNotFound(error) {
  const code = String(error?.code || "").toLowerCase();
  const message = String(error?.message || "").toLowerCase();
  return error?.status === 404 || code === "user_not_found" ||
    message.includes("user not found") || message.includes("no user found");
}

export function createAccountClosureOutboxWorkerHandler(dependencies = {}) {
  const env = typeof dependencies.env === "function" ? dependencies.env : () => undefined;
  const createAdminClient = dependencies.createAdminClient;
  const fetchImpl = typeof dependencies.fetchImpl === "function" ? dependencies.fetchImpl : globalThis.fetch;

  return async function handleAccountClosureOutboxWorker(request) {
    if (request.method !== "POST") return response({ error: "method_not_allowed" }, 405);

    const url = env("SUPABASE_URL") || "";
    const serviceRoleKey = env("SUPABASE_SERVICE_ROLE_KEY") || "";
    let localCiAllowed = false;
    try {
      const parsedUrl = new URL(url);
      localCiAllowed = env("R42_ALLOW_LOCAL_TEST") === "true"
        && parsedUrl.protocol === "http:"
        && ["127.0.0.1", "localhost", "kong"].includes(parsedUrl.hostname);
    } catch {
      localCiAllowed = false;
    }
    if (projectRef(url) !== STAGING_PROJECT_REF && !localCiAllowed) {
      return response({ error: "staging_only" }, 404);
    }
    if (!serviceRoleKey || typeof createAdminClient !== "function") {
      return response({ error: "worker_not_configured" }, 503);
    }
    if (!secureEqual(request.headers.get("Authorization") || "", "Bearer " + serviceRoleKey)) {
      return response({ error: "service_authorization_required" }, 401);
    }

    let body;
    try {
      const declaredLength = Number(request.headers.get("Content-Length") || "0");
      if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
        return response({ error: "request_too_large" }, 413);
      }
      body = JSON.parse(await readBody(request));
    } catch (error) {
      return response({
        error: error?.message === "request_too_large" ? "request_too_large" : "invalid_json",
      }, error?.message === "request_too_large" ? 413 : 400);
    }
    if (!isRecord(body) ||
      Object.keys(body).some(key => !["action", "closureId", "maxTasks"].includes(key)) ||
      body.action !== "drain" ||
      typeof body.closureId !== "string" ||
      !/^clo_[A-Za-z0-9_-]{12,96}$/.test(body.closureId)) {
      return response({ error: "invalid_worker_request" }, 400);
    }
    const maxTasks = body.maxTasks === undefined ? 6 : Number(body.maxTasks);
    if (!Number.isInteger(maxTasks) || maxTasks < 1 || maxTasks > MAX_TASKS) {
      return response({ error: "invalid_max_tasks" }, 400);
    }

    let admin;
    try {
      admin = createAdminClient(url, serviceRoleKey);
    } catch {
      return response({ error: "worker_not_configured" }, 503);
    }

    const closureId = body.closureId;
    const workerRef = WORKER_REF();
    const actorRef = ACTOR_REF();
    const summary = {
      closureId,
      lifecycleInventoryVersion: ACCOUNT_DATA_LIFECYCLE_INVENTORY_VERSION,
      adapterReadiness: ACCOUNT_CLOSURE_DESTINATIONS.map(adapter => ({
        destination: adapter.destination,
        readiness: adapter.readiness,
        productionReady: adapter.productionReady,
      })),
      processorDispositionTargets: PROCESSOR_DISPOSITION_TARGETS.map(target => ({
        providerKey: target.providerKey,
        providerName: target.providerName,
        endpointHost: target.endpointHost,
        dataCategory: target.dataCategory,
        readiness: target.readiness,
        productionReady: target.productionReady,
      })),
      claimed: 0,
      processed: 0,
      retryScheduled: 0,
      failed: 0,
      blockedCodes: [],
      authDeletion: "not_authorized",
    };

    async function rpc(name, args) {
      const result = await admin.rpc(name, args);
      if (result?.error) {
        const error = new Error(normalizeRpcError(result.error));
        error.cause = result.error;
        throw error;
      }
      return result?.data;
    }

    async function context() {
      const result = rows(await rpc("get_account_closure_worker_context_v1", {
        p_closure_id: closureId,
      }))[0];
      if (!result) throw new Error("closure_not_found");
      return result;
    }

    async function verifySyntheticAuthUser(userId) {
      if (typeof userId !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId)) {
        throw new Error("synthetic_identity_required");
      }
      const result = await admin.auth.admin.getUserById(userId);
      if (result?.error || !result?.data?.user) throw new Error("synthetic_auth_user_lookup_failed");
      const user = result.data.user;
      if (typeof user.email !== "string" ||
        !user.email.toLowerCase().endsWith("@example.invalid") ||
        !user.email_confirmed_at) {
        throw new Error("synthetic_identity_required");
      }
      return user;
    }

    async function ensureAuthDeletionTask() {
      const prepared = rows(await rpc("prepare_account_auth_deletion_v1", {
        p_closure_id: closureId,
      }))[0];
      if (!prepared) throw new Error("auth_deletion_target_not_prepared");
      if (prepared.already_deleted === true) {
        summary.authDeletion = "already_verified_deleted";
        return;
      }
      if (typeof prepared.auth_user_id !== "string" ||
        !/^[a-f0-9]{64}$/.test(prepared.auth_user_sha256 || "")) {
        throw new Error("auth_deletion_target_invalid");
      }
      const binding = rows(await rpc("get_account_closure_subject_binding_v1", {
        p_closure_id: closureId,
      }))[0];
      if (!binding) throw new Error("account_subject_binding_missing");
      if (binding.binding_state === "active") {
        await rpc("detach_closed_account_subject_ref_v1", {
          p_closure_id: closureId,
          p_expected_version: Number(binding.closure_version),
        });
      } else if (binding.binding_state !== "detached") {
        throw new Error("account_subject_binding_invalid");
      }
      await rpc("enqueue_account_auth_deletion_task_v1", {
        p_closure_id: closureId,
      });
      summary.authDeletion = "queued_after_receipt_and_detachment";
    }

    let initial;
    let preflightStage = "load_worker_context";
    try {
      initial = await context();
      if (initial.closure_state === "requested") {
        preflightStage = "verify_synthetic_auth_user";
        if (!initial.auth_user_id) throw new Error("synthetic_auth_subject_binding_missing");
        await verifySyntheticAuthUser(initial.auth_user_id);
        preflightStage = "enqueue_initial_outbox_work";
        await rpc("enqueue_account_closure_workflow_v1", { p_closure_id: closureId });
      } else if (initial.closure_state === "closed_with_receipt") {
        preflightStage = "prepare_post_receipt_auth_deletion";
        await ensureAuthDeletionTask();
      } else if (initial.closure_state === "blocked") {
        summary.blockedCodes.push("closure_lifecycle_blocked");
      }
    } catch (error) {
      const cause = error?.cause && typeof error.cause === "object" ? error.cause : error;
      return response({
        ...summary,
        error: error?.message || "closure_preflight_failed",
        ...(localCiAllowed ? {
          diagnosticStage: preflightStage,
          diagnosticCode: String(cause?.code || "").slice(0, 40),
          diagnosticMessage: String(cause?.message || error?.message || "")
            .replace(/Bearer\\s+[^\\s]+/gi, "Bearer [redacted]")
            .slice(0, 240),
        } : {}),
      }, error?.message === "closure_not_found" ? 404 : 409);
    }

    async function recordEvidence(task, kind, evidenceBody) {
      const result = rows(await rpc("record_account_closure_execution_evidence_v1", {
        p_closure_id: closureId,
        p_outbox_id: task.outbox_id,
        p_destination: task.destination,
        p_evidence_kind: kind,
        p_evidence_body: evidenceBody,
      }))[0];
      if (!result || !/^evd_[A-Za-z0-9_-]{12,96}$/.test(result.evidence_ref || "") ||
        !/^[a-f0-9]{64}$/.test(result.evidence_sha256 || "")) {
        throw new Error("execution_evidence_write_failed");
      }
      return result;
    }

    async function settle(task, outcome, errorCode = null, delaySeconds = null) {
      const exhausted = outcome === "retryable_failure" &&
        Number.isFinite(Number(task.attempts)) &&
        Number.isFinite(Number(task.max_attempts)) &&
        Number(task.attempts) >= Number(task.max_attempts);
      const finalOutcome = exhausted ? "failed" : outcome;
      const nextAt = finalOutcome === "retryable_failure" && delaySeconds !== null
        ? new Date(Date.now() + delaySeconds * 1000).toISOString()
        : null;
      await rpc("settle_account_closure_outbox_v1", {
        p_outbox_id: task.outbox_id,
        p_expected_version: Number(task.version),
        p_worker_ref: workerRef,
        p_outcome: finalOutcome,
        p_error_code: finalOutcome === "processed" ? null : errorCode,
        p_next_attempt_at: nextAt,
      });
      if (finalOutcome === "processed") summary.processed++;
      else if (finalOutcome === "retryable_failure") summary.retryScheduled++;
      else summary.failed++;
    }

    async function processTask(task) {
      if (!isRecord(task) ||
        task.closure_id !== closureId ||
        typeof task.outbox_id !== "string" ||
        typeof task.destination !== "string" ||
        !Number.isFinite(Number(task.version))) {
        throw new Error("claimed_outbox_row_invalid");
      }

      if (task.destination === "paypal_subscription_cancel") {
        const ctx = await context();
        if (!ctx.auth_user_id) throw new Error("synthetic_auth_user_id_unavailable");
        await verifySyntheticAuthUser(ctx.auth_user_id);

        const lookup = await admin.from("paypal_subscriptions")
          .select("paypal_subscription_id,plan_key,paypal_plan_id,status")
          .eq("user_id", ctx.auth_user_id)
          .limit(26);
        if (lookup?.error || !Array.isArray(lookup?.data)) {
          const evidence = await recordEvidence(task, "paypal_lookup_failed", {
            adapter: "paypal_subscriptions",
            lookupSucceeded: false,
            sideEffectAttempted: false,
            scope: "synthetic-staging-only",
          });
          await settle(task, "retryable_failure", "paypal_subscription_lookup_failed", 300);
          summary.blockedCodes.push("paypal_subscription_lookup_failed");
          return;
        }

        const subscriptions = lookup.data;
        if (subscriptions.length === 0) {
          const evidence = await recordEvidence(task, "paypal_not_applicable", {
            subscriptionRecordFound: false,
            lookupSucceeded: true,
            sideEffectAttempted: false,
            outcome: "not_applicable",
            scope: "synthetic-staging-only",
          });
          const current = rows(await rpc("get_account_closure_disposition_v1", {
            p_closure_id: closureId,
            p_category_key: "paypal_subscription_metadata",
          }))[0];
          if (!current) throw new Error("paypal_disposition_missing");
          if (current.status === "pending") {
            await rpc("set_account_closure_disposition_v1", {
              p_closure_id: closureId,
              p_category_key: "paypal_subscription_metadata",
              p_expected_revision: Number(current.revision),
              p_event_id: "evt_" + crypto.randomUUID().replaceAll("-", ""),
              p_status: "not_applicable",
              p_actor_ref: actorRef,
              p_evidence_ref: evidence.evidence_ref,
              p_retention_basis_code: null,
              p_retention_until: null,
            });
          } else if (current.status !== "not_applicable" && current.status !== "completed") {
            throw new Error("paypal_disposition_not_resolvable");
          }
          await settle(task, "processed");
          summary.paypalCancellation = "not_applicable";
          return;
        }

        // The bounded lookup fails closed rather than silently omitting older
        // subscriptions if the account has more rows than this adapter can audit.
        if (subscriptions.length > 25) {
          const evidence = await recordEvidence(task, "paypal_adapter_blocked", {
            reason: "subscription_record_limit_exceeded",
            maximumSubscriptionRecords: 25,
            returnedSubscriptionRecords: subscriptions.length,
            sideEffectAttempted: false,
            scope: "synthetic-staging-only",
          });
          await settle(task, "retryable_failure", "paypal_subscription_record_limit_exceeded", 900);
          summary.blockedCodes.push("paypal_subscription_record_limit_exceeded");
          return;
        }

        const seenSubscriptionIds = new Set();
        for (const row of subscriptions) {
          const subscriptionId = row?.paypal_subscription_id;
          const planKey = row?.plan_key;
          const configuredPlanId = planKey === "monthly"
            ? env("PAYPAL_PLAN_MONTHLY_ID") || ""
            : planKey === "yearly"
              ? env("PAYPAL_PLAN_YEARLY_ID") || ""
              : "";
          if (typeof subscriptionId !== "string" || !/^I-[A-Z0-9]+$/i.test(subscriptionId)
            || !["monthly", "yearly"].includes(planKey)
            || !/^P-[A-Z0-9]+$/i.test(configuredPlanId)
            || row.paypal_plan_id !== configuredPlanId
            || seenSubscriptionIds.has(subscriptionId)) {
            const evidence = await recordEvidence(task, "paypal_adapter_blocked", {
              reason: "local_subscription_reference_or_plan_invalid",
              subscriptionRecords: subscriptions.length,
              sideEffectAttempted: false,
              scope: "synthetic-staging-only",
            });
            await settle(task, "retryable_failure", "paypal_subscription_reference_invalid", 900);
            summary.blockedCodes.push("paypal_subscription_reference_invalid");
            return;
          }
          seenSubscriptionIds.add(subscriptionId);
        }

        const verifiedCancellations = [];
        for (const row of subscriptions) {
          const cancellation = await cancelPayPalSandboxSubscription({
            env,
            subscriptionId: row.paypal_subscription_id,
            ownerUserId: ctx.auth_user_id,
            planKey: row.plan_key,
            fetchImpl,
          });
          if (!cancellation.ok) {
            const evidence = await recordEvidence(task,
              verifiedCancellations.length > 0 ? "paypal_cancellation_partial_verified" : "paypal_cancellation_blocked",
              {
                provider: "paypal-sandbox",
                scope: "synthetic-staging-only",
                subscriptionRecords: subscriptions.length,
                verifiedCancellations,
                blockedCode: cancellation.code,
                cancellationAccepted: cancellation.cancellationAccepted === true,
                sideEffectAttempted: verifiedCancellations.some(item => item.cancelAttempted)
                  || cancellation.cancelAttempted === true,
              });
            const retryCode = cancellation.code || "paypal_cancellation_unverified";
            await settle(task, "retryable_failure", retryCode, 900);
            summary.blockedCodes.push(retryCode);
            summary.paypalCancellation = "retryable_failure";
            return;
          }
          verifiedCancellations.push({
            subscriptionSha256: cancellation.subscriptionSha256,
            planSha256: cancellation.planSha256,
            planKey: cancellation.planKey,
            statusBefore: cancellation.statusBefore,
            statusAfter: cancellation.statusAfter,
            cancelAttempted: cancellation.cancelAttempted,
            alreadyInactive: cancellation.alreadyInactive,
          });
        }

        const evidence = await recordEvidence(task, "paypal_subscriptions_cancelled_verified", {
          provider: "paypal-sandbox",
          scope: "synthetic-staging-only",
          subscriptionRecords: subscriptions.length,
          verifiedCancellations,
          allProviderStatusesVerified: true,
          sideEffectAttempted: verifiedCancellations.some(item => item.cancelAttempted),
        });
        const current = rows(await rpc("get_account_closure_disposition_v1", {
          p_closure_id: closureId,
          p_category_key: "paypal_subscription_metadata",
        }))[0];
        if (!current) throw new Error("paypal_disposition_missing");
        if (current.status === "pending") {
          await rpc("set_account_closure_disposition_v1", {
            p_closure_id: closureId,
            p_category_key: "paypal_subscription_metadata",
            p_expected_revision: Number(current.revision),
            p_event_id: "evt_" + crypto.randomUUID().replaceAll("-", ""),
            p_status: "completed",
            p_actor_ref: actorRef,
            p_evidence_ref: evidence.evidence_ref,
            p_retention_basis_code: null,
            p_retention_until: null,
          });
        } else if (current.status !== "completed") {
          throw new Error("paypal_disposition_not_resolvable");
        }
        await settle(task, "processed");
        summary.paypalCancellation = "sandbox_cancellation_verified";
        return;
      }

      if (task.destination === "auth_identity_delete") {
        const prepared = rows(await rpc("prepare_account_auth_deletion_v1", {
          p_closure_id: closureId,
        }))[0];
        if (!prepared) throw new Error("auth_deletion_target_not_prepared");
        let deleteApiInvoked = false;
        let verifiedAbsent = prepared.already_deleted === true;
        if (!verifiedAbsent) {
          const userId = prepared.auth_user_id;
          if (typeof userId !== "string" ||
            !/^[a-f0-9]{64}$/.test(prepared.auth_user_sha256 || "")) {
            throw new Error("auth_deletion_target_invalid");
          }
          const found = await admin.auth.admin.getUserById(userId);
          if (found?.error) {
            if (isUserNotFound(found.error)) verifiedAbsent = true;
            else throw new Error("auth_user_lookup_failed");
          } else {
            const user = found?.data?.user;
            if (!user || typeof user.email !== "string" ||
              !user.email.toLowerCase().endsWith("@example.invalid") ||
              !user.email_confirmed_at) {
              throw new Error("synthetic_identity_required");
            }
            const deletion = await admin.auth.admin.deleteUser(userId);
            if (deletion?.error) throw new Error("auth_user_delete_failed");
            deleteApiInvoked = true;
            const verify = await admin.auth.admin.getUserById(userId);
            if (verify?.error && isUserNotFound(verify.error)) {
              verifiedAbsent = true;
            } else if (!verify?.error && !verify?.data?.user) {
              verifiedAbsent = true;
            } else {
              throw new Error("auth_user_absence_not_verified");
            }
          }
        }
        if (!verifiedAbsent) throw new Error("auth_user_absence_not_verified");
        const evidence = await recordEvidence(task, "auth_user_deleted_verified", {
          authUserSha256: prepared.auth_user_sha256,
          deleteApiInvoked,
          alreadyMarkedDeleted: prepared.already_deleted === true,
          verifiedAbsent: true,
          scope: "synthetic-staging-only",
        });
        await rpc("mark_account_auth_deleted_v1", {
          p_closure_id: closureId,
          p_auth_user_sha256: prepared.auth_user_sha256,
          p_evidence_ref: evidence.evidence_ref,
          p_actor_ref: actorRef,
        });
        await settle(task, "processed");
        summary.authDeletion = "deleted_and_absence_verified";
        return;
      }

      const missingAdapters = {
        processor_disposition: "processor_deletion_adapter_not_configured",
        log_disposition: "log_deletion_adapter_not_configured",
        backup_inventory: "backup_inventory_adapter_not_configured",
        tombstone_publish: "tombstone_storage_adapter_not_configured",
      };
      const code = missingAdapters[task.destination];
      if (!code) {
        await recordEvidence(task, "unsupported_destination", {
          destination: task.destination,
          sideEffectAttempted: false,
          scope: "synthetic-staging-only",
        });
        await settle(task, "failed", "unsupported_outbox_destination");
        summary.blockedCodes.push("unsupported_outbox_destination");
        return;
      }

      await recordEvidence(task, "adapter_not_configured", {
        destination: task.destination,
        adapterConfigured: false,
        sideEffectAttempted: false,
        outcome: "blocked_retry",
        scope: "synthetic-staging-only",
      });
      await settle(task, "retryable_failure", code, 900);
      summary.blockedCodes.push(code);
    }

    try {
      for (let i = 0; i < maxTasks; i++) {
        const claimed = rows(await rpc("claim_account_closure_outbox_for_closure_v1", {
          p_closure_id: closureId,
          p_worker_ref: workerRef,
          p_lease_seconds: 60,
        }))[0];
        if (!claimed) break;
        summary.claimed++;
        try {
          await processTask(claimed);
        } catch (error) {
          const code = /^[a-z][a-z0-9_]{0,63}$/.test(error?.message || "")
            ? error.message
            : "outbox_execution_failed";
          try {
            await settle(claimed, "retryable_failure", code, 300);
            summary.blockedCodes.push(code);
          } catch {
            summary.blockedCodes.push("outbox_lease_or_settlement_failed");
          }
        }
      }
    } catch {
      summary.blockedCodes.push("outbox_claim_failed");
    }

    return response({
      ...summary,
      worker: "r42-staging-synthetic-only",
      productionTouched: false,
      providerDeletionClaimed: false,
    });
  };
}
