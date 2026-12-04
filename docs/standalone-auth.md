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

## Authentication migration

- Existing Admin bcrypt password hashes are copied into the server-only `admin_credentials` table. The existing Admin passwords remain usable after the secret is configured.
- New Admin accounts are created without Supabase Auth.
- Customer login issues a signed JWT and stores only its SHA-256 digest in the existing server-only `sessions` table.
- Existing UUID-shaped Customer sessions remain temporarily supported until they expire or are replaced by a new login.
- Admin idle timeout remains 15 minutes; absolute lifetime remains 12 hours.
- Customer idle timeout remains 30 minutes; absolute lifetime remains 30 days.
