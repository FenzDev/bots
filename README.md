# Fenz Study Helper Bots

A TypeScript service that runs Telegram study-helper bots, scheduled timetable
and weather jobs, and a Discord bot for forwarding selected Telegram messages.
MongoDB stores runtime configuration, resources, message history, and forwarding
routes.

## Bots and features

- **ChillBot** — AI-assisted replies in tracked chats, message history, and
  superadmin tools for configuring the bots.
- **ResourcesBot** — browse SIQ L3 resources with `/res`; collect and review
  resource submissions.
- **TimetableBot** — retrieve the latest timetable PDF with `/edt`; scheduled
  checks publish timetable changes.
- **GuardBot** — registered Telegram bot; feature-specific handlers are not
  currently included.
- **promoDiscordBot** — sends messages from configured Telegram chats/topics to
  Discord channels, provides group-selection buttons, and offers utility slash
  commands.

Scheduled weather forecast broadcasts are also loaded by the service.

## Requirements

- Node.js supported by the installed dependencies
- pnpm (the project is configured for pnpm 11)
- A MongoDB database
- Telegram bot tokens and a Discord bot token
- Google AI, Google Drive, and Apps Script credentials for the corresponding
  features

## Setup

```powershell
pnpm install
Copy-Item .example.env .env
```

On macOS or Linux, use `cp .example.env .env` instead. Fill in the required
values in `.env` before starting the service. The Discord token and guild ID
may be left blank in development. Keep real credentials private and do not
commit `.env`.

When enabling the Discord bot, set `DISCORD_WEBHOOK_ENCRYPTION_KEY` to a
random 32-byte key encoded as 64 hexadecimal characters. Generate one with
`node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`.
Keep the key backed up and unchanged: webhook tokens stored in MongoDB cannot
be decrypted after the key is lost or rotated.

The development and production scripts set `NODE_ENV` automatically. `PORT`
defaults to `3000`; all other variables below must be configured.

| Variables | Purpose |
| --- | --- |
| `WEB_URL`, `PORT` | Public base URL and HTTP server port. Production Telegram webhooks require a publicly reachable HTTPS URL. |
| `TELEGRAM_*_TOKEN`, `TELEGRAM_*_USERNAME` | Credentials for ChillBot, GuardBot, ResourcesBot, and TimetableBot. |
| `TELEGRAM_WEBHOOK_SECRET` | Secret used to verify Telegram webhook requests. |
| `TELEGRAM_SUPERADMIN_ID`, `TELEGRAM_SUPERADMIN_USERNAME` | Superadmin identity for administrative commands. |
| `DISCORD_PROMO_BOT_TOKEN` | Token for `promoDiscordBot`; required in production, optional in development. |
| `DISCORD_WEBHOOK_ENCRYPTION_KEY` | 32-byte hex key used to encrypt forwarding webhook tokens in MongoDB; required when the Discord bot token is set. |
| `DISCORD_PROMO_GUILD_ID` | Optional guild ID for immediate, server-specific slash-command registration. Omit to register commands globally. |
| `MONGODB_URI`, `DB_MAX_HISTORY_MESSAGES` | MongoDB connection and Telegram message-history limit. |
| `GOOGLE_AI_API_KEY` | Google AI access for ChillBot. |
| `GDRIVE_BASE_ID`, `GOOGLE_APPS_SCRIPT_URL`, `GOOGLE_APPS_SCRIPT_SECRET` | Google Drive resources and Apps Script integration. |
| `TIMETABLE_CHECK_SCHEDULE`, `TIMETABLE_CHECK_SETTLEMENT_DELAY` | Timetable check schedule and change-settlement delay. |

See [.example.env](./.example.env) for the complete variable list.

## Run and build

```sh
pnpm dev
```

Development runs the TypeScript entry point with watch mode. Each distinct
Telegram bot token uses long polling, and `promoDiscordBot` connects to the
Discord Gateway. Its slash commands are registered at startup; setting
`DISCORD_PROMO_GUILD_ID` makes them available to that server without waiting
for global command propagation.

Discord provides `/help`, `/ping`, `/serverinfo`, `/userinfo`, and the
administrator-only `/setup` command. `/setup` posts the ISIL/SIQ group panel;
selecting a group prompts the member for their real full name, sets their server
nickname to `Full name [Group]` (for example, `Amina Benali [SIQ 1]`), and
assigns that group role and `Student`, while removing any previous ISIL/SIQ
group role and the `Foreign` role. A welcome DM asks members to DM or mention an
Admin if they entered incorrect information. Create the `Student` role and all
eight group roles in Discord before using the panel. The bot needs permission
to manage those roles and nicknames, and its highest role must be above the
roles it assigns and removes and the member whose nickname it changes.
When a member reacts to a message forwarded by the bot, it privately sends
English and French instructions for creating a thread the first time per
member. This is a direct message, not an ephemeral reply; members who disable
server DMs may not receive it.
Administrators can use `/purge amount` to delete up to 100 newest messages from
the current text channel. Discord skips messages older than 14 days, and the bot
needs **Manage Messages** permission in the channel. Forwarding records for
messages successfully deleted by the command are removed from MongoDB as well.

If the Discord token is blank in development, the bot will not log in and
Telegram-to-Discord forwarding is ignored until the Discord client is ready.

```sh
pnpm typecheck
pnpm build
pnpm start
```

`pnpm build` compiles TypeScript into `dist/` and copies runtime assets.
`pnpm start` runs the compiled app in production: Telegram bots use webhook
routes at `/webhook/<bot-name>`, while the Discord bot maintains its Gateway
connection. Ensure `WEB_URL` points to the deployed service and that the
deployment accepts requests on `PORT`.

`pnpm test` is currently a placeholder; no automated test suite is configured.

## Forward Telegram messages to Discord

1. Add the Discord bot to the target server and grant it **View Channel**,
   **Manage Webhooks**, **Send Messages**, and **Attach Files** permissions.
   Forwarded messages are sent through a webhook named
   `Forwarded from [Telegram chat name]`, using the Telegram chat's small
   profile photo when available.
2. In Telegram, add the bots that should observe messages to the source chat.
   For production, make sure Telegram webhooks are active for those bots.
3. Use ChillBot's superadmin-only `/chatinfo` command to find the Telegram chat
   and topic IDs.
4. Configure a route with `/setforward` in ChillBot:

   ```text
   /setforward fromChatId=-1001234567890 fromThreadId=null mentions=[] includeBareText=false toChannelId=12345678901234567
   ```

`fromThreadId=null` matches messages outside forum topics. Set it to a topic ID
to forward only that topic. `mentions` is optional and accepts Discord user or
role IDs and the literal `@everyone`, for example
`mentions=[12345678901234567,@everyone]`. IDs matching roles in the destination
server are sent as role mentions; other IDs are treated as user mentions.
Omitting it or using `mentions=[]` sends no Discord mentions. `@everyone`
pings every server member; use it carefully. For role pings, the role must be
mentionable or the bot must have permission to mention everyone and roles.
When the forwarded message text has 1–29 characters, it is placed on the same
line after the configured mentions.
`includeBareText` defaults to `true`; set it to `false` to skip messages that
contain only plain text. Text messages with URL or text-link entities, as well
as messages containing files, other media, or captions, are still forwarded.
If Telegram's file download limit or Discord's attachment size limit prevents
a file from being attached, forwarding falls back to a link to the original
Telegram message when that chat supports message links.

Messages and common media are forwarded to each matching route. Open Telegram
polls are recreated as Discord polls and include an embed linking to the
original Telegram message when available. Telegram's multiple-answer setting
is preserved. The Discord poll uses the Telegram poll's remaining duration when
available, defaults to 7 days otherwise, and is limited to Discord's 1–168
hour range. Closed Telegram polls remain link-only embeds. Telegram quizzes are
recreated as regular Discord polls because the correct answer may not be
available to the bot. If a poll exceeds Discord's answer-count or answer-length
limits, only its Telegram link (or text fallback) is forwarded. An original
Telegram message is deduplicated per Discord destination, including when it is
forwarded through multiple tracked Telegram chats. Telegram exposes original
chat/message IDs for channel forwards; for some group or private forwards those
IDs are hidden, so the service uses a best-effort fingerprint based on the
original sender, forward date, and message content or media identity. Identical
messages can occasionally collide in that fallback.
Telegram media groups are buffered briefly and sent as one Discord message with
their available attachments together. Album downloads are capped at 20 MiB in
total to limit memory use; files that exceed the cap fall back to Telegram links
when available. Edits to grouped albums are not currently synchronized.
When Telegram reports an edit to a tracked source message, the corresponding
Discord webhook message is updated in place, including its text, captions, and
attachments. Discord does not support editing an existing poll, so poll edits
are logged and only the message content is refreshed.

The service creates one Discord webhook per Telegram source chat and
destination channel, reusing it for different topics in that chat. Webhook
tokens are encrypted in MongoDB using `DISCORD_WEBHOOK_ENCRYPTION_KEY`; the key
must remain stable to keep existing forwarding webhooks usable. The Telegram
chat name and avatar are read when its webhook is first created.

### Manually backfill forwarded messages

To relay older messages that Telegram will no longer deliver as bot updates,
start a session in a private ChillBot chat:

```text
/startmanualforward asChatId=-1001234567890 mentions=[] includeBareText=false toChannelId=12345678901234567
```

The `mentions` field accepts the same user/role IDs and optional `@everyone`
value as `/setforward`.
Then manually forward the old messages to that ChillBot chat and finish with
`/endmanualforward`. `asChatId` selects the Telegram chat whose name and photo
are used for the Discord webhook; ChillBot must be able to retrieve that chat's
profile. The selected mentions and `includeBareText` setting apply to the
whole batch. Messages are sent to Discord sequentially, and ChillBot reports
the number forwarded, skipped, and failed.

This collection is held only in memory and is limited to 2000 messages per
batch. Restarting or replacing the service loses an active collection or
interrupts an active batch. Keep batches small on Render's free tier; use a
persistent queue if you need restart-safe backfills.

### Timetable alerts to Discord

Set the Discord destination from ChillBot as the superadmin:

```text
/set_edt_discord_channel 12345678901234567
```

When the existing timetable check broadcasts an update to Telegram, the bot
also sends a separate Discord message and embed for each affected group, with
no PDF download or attachment. Each message mentions its matching role, and
the `Timetable` label links to the source. Each message includes the update
time in Algiers local time. Whole-section `#l3_isil` or
`#l3_siq` updates mention all four roles in that section, but do not ping
`@everyone`. Oversized updates are split into additional embed messages to
stay within Discord's limits. The Discord bot needs permission to send messages;
each role must be mentionable or the bot must have permission to mention roles.

## Project layout

- `src/handlers/` — Telegram bot commands and update handlers; `shared/` handlers
  are loaded by each distinct Telegram bot.
- `src/services/` — feature and integration logic, including Telegram-to-Discord
  forwarding.
- `src/repositories/` — MongoDB access and indexes.
- `src/config/` — environment validation and configuration schemas.
- `src/schedules/` — scheduled timetable and weather jobs.
- `src/lib/bots/` — Telegram bot instances, Discord client, and handler loading.
