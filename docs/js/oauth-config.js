// Site-owner configuration: optional built-in OAuth Client IDs.
//
// Paste ONE Client ID per provider here to give every visitor one-click
// sign-in ("Sign in with Google" / "Sign in with Microsoft") — no Client ID
// field, no setup steps for normal users. Leave a provider empty to keep
// asking visitors for their own Client ID under "Use your own OAuth Client ID".
//
// A Client ID is public, not a secret. It only works with the redirect URIs
// registered for it, so register this exact one in the provider's console:
//   https://<your-github-user>.github.io/<repo>/oauth2callback.html
//
// Google (free personal Gmail account is enough):
//   1. console.cloud.google.com -> new project -> APIs & Services -> Library ->
//      enable "Gmail API".
//   2. OAuth consent screen: External; add your Gmail as a test user (or
//      Publish the app); scopes gmail.send and gmail.readonly.
//   3. Credentials -> Create credentials -> OAuth client ID -> Web application.
//      Add the redirect URI above. Copy the Client ID (ends in
//      .apps.googleusercontent.com) into `google` below.
//   Note: until Google verifies the app, the consent screen shows an
//   "unverified app" warning (Advanced -> Go to ...) and a Testing-mode app is
//   limited to its added test users (100). Both are free.
//
// Microsoft (free personal Outlook/Hotmail account is enough):
//   1. portal.azure.com -> Microsoft Entra ID -> App registrations -> New
//      registration -> platform "Single-page application (SPA)" with the
//      redirect URI above -> Register.
//   2. Authentication: Access tokens (implicit) enabled.
//   3. API permissions: Microsoft Graph delegated Mail.Send, Mail.Read,
//      User.Read. Copy the Application (client) ID into `microsoft` below.
//
// After editing, commit and push to main: the deploy workflow publishes it.
export const DEFAULT_CLIENT_IDS = {
  google: '',
  microsoft: '',
};
