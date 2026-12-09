# Sunny Basin Bot — clean installation
Copy the entire bot directory into your repository root. Merge the supplied root .assetsignore with your existing file (keep /bot and /bot/**). Never expose backend files as website assets. Node.js 22+ recommended. Run commands from bot/.

1. npm install
2. npx wrangler login
3. npx wrangler d1 create sunnybasin-bot
4. Copy the returned database UUID into wrangler.toml, replacing REPLACE_WITH_DATABASE_ID.
5. npx wrangler d1 execute sunnybasin-bot --remote --file=schema.sql
6. In Discord Developer Portal select your existing application. Under OAuth2 add https://bot.sunnybasin.pp.ua/api/auth/callback as a redirect. Copy the application ID, public key and OAuth client secret. Run each command and enter its value privately:
   - npx wrangler secret put DISCORD_APPLICATION_ID
   - npx wrangler secret put DISCORD_PUBLIC_KEY
   - npx wrangler secret put DISCORD_CLIENT_SECRET
7. npm run deploy
8. In Cloudflare Workers & Pages > sunnybasin-bot > Settings > Domains & Routes, add custom domain bot.sunnybasin.pp.ua (requires active Cloudflare zone).
9. When ready to switch, disconnect BotGhost, reset the existing bot token in Discord Developer Portal > Bot, and run npx wrangler secret put DISCORD_BOT_TOKEN. Do not create a new application. Set Interactions Endpoint URL under General Information to https://bot.sunnybasin.pp.ua/api/interactions and save.
10. Register commands locally (PowerShell):

```powershell
$env:DISCORD_APPLICATION_ID = 'YOUR_APPLICATION_ID'
$env:DISCORD_BOT_TOKEN = Read-Host 'New bot token'
$env:DISCORD_GUILD_ID = 'YOUR_TEST_SERVER_ID'
npm run register
Remove-Item Env:DISCORD_BOT_TOKEN
```

For global registration, repeat with the token and application ID set and remove DISCORD_GUILD_ID first. Registration replaces all commands in the selected scope; old commands in other scopes are not removed. To remove test guild commands after global rollout, use npm run register -- --clear with the test guild ID set (destructive to commands in that scope). Global propagation may take time.

Bot permissions: View Channels, Send Messages, Embed Links, Attach Files, Manage Roles, Manage Channels, Create Events and Manage Events as needed. Place the bot role above RSVP roles. No Administrator permission required. Existing installation must support application commands.

Optional: configure ADMIN_USER_IDS as a comma-separated Worker variable for notification recipients; only current guild members receive DMs. Default is server owner. Dashboard at https://bot.sunnybasin.pp.ua uses Discord login and Manage Server permissions.

Test /cat, /roblox username, /dm confirmation and cancellation, /announce, /rsvp_create and signup, /loa, /event and /schedule in a private server. No music, Roblox OAuth, public events page or permanent message history. Drafts expire after 60 seconds and are deleted on use or cron cleanup. Scheduled messages are stored until delivery/cancellation; RSVP and LOA data persist. Cron runs each minute. Failed jobs are not automatically retried. Dashboard is basic command toggles and read-only records, not a visual builder. Event edit via /event only renames; popup edit supports more fields. LOA tracks records rather than assigning roles. No legacy data imported. Live integration tests are still required. Free tier subject to quotas. privacy-cleanup.sql is unnecessary for a fresh database.
