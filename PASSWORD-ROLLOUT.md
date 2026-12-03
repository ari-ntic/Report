# Password sign-in pilot for Report production

The production Google sign-in remains available. The pilot is disabled in config.js.

## Backend activation requirements

- Link each existing staff user's new username to their verified Report account ID through their Google session. Keep the same account ID for reports, authorship, roles, profile, and existing Supabase tasks. Each staff member chooses their own password.
- Put credential enrollment and verification behind the production Apps Script authorization boundary. Install the private Supabase migration after testing privileges and database availability. Keep service credentials in Apps Script properties. Apply a password policy of at least 12 characters and no more than 72 UTF-8 bytes.
- Implement pending access, email-reply approvals with display name and initials, username recovery, password changes, and four-digit reset codes. A reset request notifies the administrator and a code becomes valid for three hours when the administrator issues it. Reset attempts must be rate-limited, codes single-use, and password reset must invalidate other sessions.
- Do not seed a shared password or copy development credentials to production. Verify admin enrollment, an existing member, a new pending user, rejection, mail approval, change password, reset, and retained ownership before enabling the flag.
- Confirm the production web deployment implements all six password methods through the existing Report bridge. Rollback requires only switching the flag back to false until Google access is retired.
