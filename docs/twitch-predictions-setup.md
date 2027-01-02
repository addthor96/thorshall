# Activate Twitch sign-in for predictions

## Twitch application

Register a confidential website application owned by the Thor's Hall Twitch account at https://dev.twitch.tv/console/apps. Twitch requires verified email, two-factor authentication and its registration challenge. The application name appears when viewers authorize sign-in; use a name such as `Thor's Hall Predictions`.

Register this exact OAuth redirect URL:

```
https://thorshall.gg/.netlify/functions/hunt-twitch?action=callback
```

Use the Client ID and Client Secret from this application. Do not reuse another website's credentials or expose the secret in a page, repository or chat.

## Netlify configuration

Add these environment variables to the Thor's Hall Netlify project's **Functions** scope and **Production** context:

- `TWITCH_CLIENT_ID`: the application's client ID.
- `TWITCH_CLIENT_SECRET`: the application's client secret; mark it as containing secret values.

Keep the existing `STATS_SESSION_SECRET` unchanged. No new signing password is needed. Redeploy after saving the variables. Production uses the fixed registered callback above; `TWITCH_REDIRECT_URI` is only for an explicitly registered local/preview callback and must match that environment's origin.

## Verification

1. Open `/bonus-hunt` signed out. Predictions should be near the top, with a Twitch sign-in button and no editable username.
2. Sign in through Twitch. Check that the returned handle matches your Twitch account and the selected hunt is preserved.
3. Submit a guess during collection, then use Change prediction to save a new amount. The same account keeps one current guess across browsers; an outdated edit must refresh before it can replace a newer save.
4. Click Start opening bonuses in the manager and confirm both new entries and edits lock immediately. Click Back to hunting and confirm collection resumes and existing guesses can be edited again without losing payouts. Start opening bonuses again, finish the hunt and confirm the closest three final saved guesses are ranked.
5. Sign out and confirm the entry form is replaced by the sign-in prompt.

Without the Twitch app variables, the feature fails closed: the page and podium remain available, but new predictions cannot be submitted. Local tests use a clearly isolated fake Twitch provider and throwaway session storage; these do not enable a production bypass.

## Session handling

Sessions use a separate server-side Blobs store and an opaque signed HttpOnly cookie. Twitch access tokens are encrypted at rest, used only by server code, and checked at login and at least hourly when sessions are used. Player sessions expire at the earlier of eight hours or Twitch token expiry. Player refresh tokens are discarded.

On the published production site, a fresh Twitch login by the verified owner can renew for 90 days between visits. The server retains the owner's encrypted refresh token, verifies identity again after rotation and removes the session on sign-out or detected revocation. Existing sessions need one fresh Twitch sign-in to enable renewal.

Opening Admin sets a separate browser marker. The workspace and Hunt Manager renew the short admin grant after a fresh Twitch check. Signing out of Admin clears that marker and leaves the Twitch account connected. Use the Twitch account menu to sign out completely before leaving a shared computer.
