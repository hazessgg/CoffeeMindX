# CoffeeMindX

## Account authentication

The website is served by an Express backend. Firebase Authentication remains the identity store: Firebase stores password credentials using its managed password hashing and verifies Google sign-in tokens. The backend verifies Firebase ID tokens, issues short-lived HttpOnly session cookies, sends real email, and keeps only keyed OTP hashes in Firestore.

### Configure local development

Requirements: Node.js 24.12 or newer and access to the CoffeeMindX Firebase project.

1. Install the dependencies and create a private environment file:

   ```powershell
   npm install
   Copy-Item .env.example .env
   ```

2. In Firebase Console, enable **Email/Password** and **Google** sign-in providers. Add `localhost` and the website's real HTTPS hostname under Authentication's authorized domains. For Google, finish the OAuth consent-screen configuration.

3. Configure Firebase Admin credentials. For local development, create a service-account key in Firebase Console and save it outside this repository. Set `GOOGLE_APPLICATION_CREDENTIALS` in `.env` to that file and set `FIREBASE_PROJECT_ID` to the project ID. Never commit or publish the key. On supported cloud hosts, use Application Default Credentials instead of downloading a key.

4. Configure an SMTP sender. For Gmail SMTP, enable 2-step verification and use a Google App Password; an email delivery provider is also supported. Set `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, and `MAIL_FROM`. Do not use a normal Gmail login password.

5. Generate a separate OTP hashing secret:

   ```powershell
   node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
   ```

   Put the result in `OTP_PEPPER`. Configure `PUBLIC_ORIGIN` to the exact origin serving the site. For local HTTP use `http://localhost:5500` and `SESSION_COOKIE_SECURE=false`. For HTTPS/tunnels set the HTTPS origin, set `SESSION_COOKIE_SECURE=true`, and set `TRUST_PROXY=1` only when a single trusted reverse proxy is in front of this server.

6. Start the website through Express:

   ```powershell
   npm start
   ```

   Open `http://localhost:5500`. For container/cloud deployment, bind `HOST=0.0.0.0`. Do not serve the `Client` folder directly with a static-only server: that bypasses the backend's private-page session gate.

Set `ADMIN_UID` to the existing store owner's Firebase UID to enable server-side access to `admin.html` and `admin_order.html`. If unset, the current owner UID in the admin application is used.

#
## Deploy to Netlify

This repository includes a Netlify Function adapter for the existing Express API. Do **not** deploy only the `Client` folder without the function: the browser calls `/api/auth/*`, and those routes must reach the Express authentication router.

1. Import this repository into Netlify. The checked-in `netlify.toml` sets the publish directory to `Client`, the function directory to `netlify/functions`, and rewrites `/api/*` to the API function. Use Node.js 24.12 or newer (the lockfile's Firebase SDK dependencies require a current Node runtime).
2. In **Site configuration → Environment variables**, add these server-only values:
   - `FIREBASE_PROJECT_ID` = `coffemindx-8d7cb`
   - `FIREBASE_SERVICE_ACCOUNT_JSON` = the complete Firebase Admin service-account JSON, stored as one environment-variable value. Create it in Firebase Console → Project settings → Service accounts. Never put this JSON in `Client`, commit it, or expose it to browser code.
   - `PUBLIC_ORIGIN` = `https://mindxcoffe.netlify.app` (or the exact primary custom-domain origin if the site is accessed through that domain).
   - `SESSION_COOKIE_SECURE` = `true`
   - `TRUST_PROXY` = `1`
   - `ADMIN_UID` = the Firebase UID that is allowed to administer the store.
3. For registration OTP and password-reset email, also configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`, and `OTP_PEPPER`. Generate `OTP_PEPPER` with `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"`. These are required for email features; Google session creation only needs Firebase Admin configuration.
4. In Firebase Console → Authentication → Settings → Authorized domains, add `mindxcoffe.netlify.app` and any custom domain used by the site. Enable the Google and Email/Password providers.
5. Trigger a fresh Netlify deploy after saving the variables. Then open `https://mindxcoffe.netlify.app/api/health`. It should return JSON. `configured.firebase` must be `true`; `configured.email` and `configured.otpSecret` become `true` after the optional mail settings are complete.

Netlify environment variables are available to Functions at runtime. Changing them requires a new deploy. The service-account JSON must belong to the same Firebase project as the frontend configuration.

## Account security behavior

- Registration is limited by server rate limits, accepts Gmail addresses, creates the user in Firebase Authentication, then sends a random six-digit OTP through SMTP. The OTP expires after five minutes, is stored only as an HMAC hash, allows at most five guesses, and has resend cooldown/daily limits.
- Google sign-in uses Firebase's official OAuth flow. The backend verifies the resulting signed Firebase ID token with Firebase Admin and checks the verified email on the Firebase user record. A Google account without a verified Gmail is asked to verify a Gmail address by OTP.
- `cmx_session` and `cmx_otp_flow` are HttpOnly cookies. Production session cookies use Secure and SameSite=Lax; OTP-flow cookies use SameSite=Strict. Mutating API requests also check the request origin.
- The Express server protects account, Google, order, balance, and admin pages. Except for the account-completion page itself, these pages also require a complete profile (name, phone, birth date, and address); incomplete profiles are redirected to account setup.
- Password reset uses a Firebase one-time reset action code delivered by SMTP. Firebase controls the reset-link expiry. The UI uses the same response for unknown addresses to reduce account enumeration.
- Firestore rules deny client access to OTP/rate-limit records and require `email_verified == true` for account, order, and admin operations. Review and deploy the rules only after configuring the target Firebase project:

  ```powershell
  firebase deploy --only firestore:rules,storage
  ```

- Firebase Authentication stores and hashes passwords; the Express application never stores raw passwords or its own password hashes. Do not expose Admin credentials or SMTP credentials to frontend files.

### Validation

```powershell
npm run build
npm test
```

`/api/health` reports whether Firebase Admin, SMTP, and the OTP secret are configured without returning secret values. Real delivery and Google OAuth require the project credentials, SMTP settings, authorized domain, and HTTPS production origin described above.