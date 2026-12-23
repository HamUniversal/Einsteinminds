import assert from "node:assert/strict";
import fs from "node:fs";

const htaccess = fs.readFileSync(new URL("../.htaccess", import.meta.url), "utf8");

const requiredRules = [
  "Options -Indexes",
  String.raw`RewriteRule (^|/)\.git(?:/|$) - [F,L,NC]`,
  String.raw`RewriteRule (^|/)\.github(?:/|$) - [F,L,NC]`,
  String.raw`RewriteRule (^|/)\.svn(?:/|$) - [F,L,NC]`,
  String.raw`RewriteRule (^|/)\.env(?:\..*)?$ - [F,L,NC]`,
  String.raw`RewriteRule (^|/)\.metadata\.json$ - [F,L,NC]`,
  String.raw`RewriteRule (^|/)package(?:-lock)?\.json$ - [F,L,NC]`,
  String.raw`RewriteRule (^|/)node_modules(?:/|$) - [F,L,NC]`,
  String.raw`RewriteRule \.(?:zip|tar|tgz|gz|7z|rar|mjs|cjs|sh|ya?ml|toml|sql|log|bak|old|orig|md)$ - [F,L,NC]`,
  String.raw`RewriteRule ^(?:supabase|scripts|docs|tests|schemas|domain-packs|governance)(?:/|$) - [F,L,NC]`,
  String.raw`RewriteRule ^Qwen_[^/]+$ - [F,L,NC]`,
  String.raw`RewriteRule ^[^/]+\.gitignore$ - [F,L,NC]`,
  String.raw`RewriteRule ^netlify\.toml$ - [F,L,NC]`,
];

for (const rule of requiredRules) {
  assert.ok(htaccess.includes(rule), "Missing required production web-root restriction: " + rule);
}

const assetDenyRule = String.raw`RewriteRule ^(?:assets|assets\.[0-9]+|einsteinminds-groq-ask-hostinger|EinsteinMinds-Complete-Hostinger-6-Files-2026-11-18|Einsteinminds_Safe_Preview_Package)(?:/|$) - [F,L,NC]`;
assert.ok(htaccess.includes(assetDenyRule), "Unapproved asset/build folders must remain private");

const securityHeaders = [
  'Header always set X-Content-Type-Options "nosniff"',
  'Header always set Referrer-Policy "strict-origin-when-cross-origin"',
  'Header always set X-Frame-Options "DENY"',
  'Header always set Permissions-Policy "camera=(), geolocation=(), microphone=()"',
  'Header always set Cross-Origin-Opener-Policy "same-origin-allow-popups"',
  'Header always set Strict-Transport-Security "max-age=31536000" env=HTTPS',
  'Header always set Cache-Control "no-store, no-cache, must-revalidate"',
];

for (const header of securityHeaders) {
  assert.ok(htaccess.includes(header), "Missing production response-security directive: " + header);
}

assert.ok(htaccess.includes("DirectoryIndex index.html"), "Production entry document must stay explicit");
assert.ok(
  htaccess.indexOf("RewriteRule (^|/)node_modules(?:/|$) - [F,L,NC]") <
    htaccess.indexOf("RewriteCond %{REQUEST_FILENAME} !-f"),
  "Dependency denial must run before the fallback route rules",
);

console.log("Production web-root privacy policy passed: repository metadata, environment files, package manifests, dependencies, source trees and internal file types are blocked; response headers and the approved public asset boundary remain present.");
