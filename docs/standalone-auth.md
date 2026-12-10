# Standalone Authentication Secret

The application now signs Admin and Customer session JWTs with one server-only secret named `KOPKAR_JWT_SECRET`.

## Generate a secret

Run this locally in a terminal:

```bash
node -e "console.log(require('crypto').randomBytes(64).toString('base64'))"
```

Copy the generated value into the environment of every application instance:

```env
KOPKAR_JWT_SECRET=PASTE_A_NEW_RANDOM_SECRET_HERE
```

- Add it to local `.env.local` for development.
- Add the same value to Vercel Project Settings → Environment Variables for Preview and Production, if using Vercel.
- Add the same value to the server's protected environment file when self-hosting.
- Never commit the real value, place it in a `NEXT_PUBLIC_*` variable, or expose it to browser code.
- Every running instance must use the same value so sessions work across instances.
- Rotating this value invalidates all currently issued Admin and Customer JWTs; users must log in again.

## Authentication model

- Admin passwords are stored as bcrypt hashes in the server-only `admin_credentials` table; plaintext passwords are never stored.
- New Admin accounts are created without Supabase Auth.
- Customer login issues a signed JWT and stores only its SHA-256 digest in the existing server-only `sessions` table.
- Customer sessions require signed application JWTs; legacy raw UUID cookies are not accepted.
- Admin idle timeout remains 15 minutes; absolute lifetime remains 12 hours.
- Customer idle timeout remains 30 minutes; absolute lifetime remains 30 days.


## Reverse proxy and login rate limiting

The customer and admin login actions use both account-based and IP-based
rate limits. When self-hosting, do not expose the Next.js application port
directly to the public internet. Put it behind a trusted HTTPS reverse proxy
such as Caddy or Nginx, configure the proxy to overwrite `X-Real-IP` with the
actual client address, and discard any client-supplied `X-Real-IP` or
`X-Forwarded-For` values before forwarding the request. The application
prefers `X-Real-IP`; an untrusted proxy header would let clients rotate
spoofed addresses and weaken the IP-based limit.

Keep the app port reachable only from the reverse proxy, and terminate TLS at
that proxy or at an equivalent trusted ingress.


## Create the first administrator on a fresh database

A fresh standalone database has no administrator account. After applying the
Prisma schema and PostgreSQL baseline, create the first admin exactly once:

1. Set `DATABASE_URL` to the dedicated `kopkar_app` runtime connection.
2. Set `BOOTSTRAP_ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_NAME`, and
   `BOOTSTRAP_ADMIN_PASSWORD` in the terminal environment. Use a unique
   password of at least 16 characters.
3. Run `npm run admin:bootstrap`.
4. Remove the three temporary bootstrap variables immediately after success.

The script takes a transaction-scoped advisory lock, refuses to run if any
admin already exists, checks email uniqueness case-insensitively, and inserts
the user and bcrypt password hash atomically. It never prints the password.

For Windows PowerShell, the password can be entered without echoing it:

```powershell
$env:BOOTSTRAP_ADMIN_EMAIL = "admin@example.com"
$env:BOOTSTRAP_ADMIN_NAME = "Administrator"
$securePassword = Read-Host "Password admin (minimal 16 karakter)" -AsSecureString
$env:BOOTSTRAP_ADMIN_PASSWORD = [System.Net.NetworkCredential]::new("", $securePassword).Password
npm run admin:bootstrap
Remove-Item Env:BOOTSTRAP_ADMIN_EMAIL, Env:BOOTSTRAP_ADMIN_NAME, Env:BOOTSTRAP_ADMIN_PASSWORD
Remove-Variable securePassword
```

Do not add bootstrap credentials to `.env.example`, Git, Vercel variables, or
the application runtime configuration. Use the normal authenticated admin
management screen for any subsequent accounts.
