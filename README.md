# Zeno

Zeno is a lightweight Vue 3 chat client backed by OpenIM. The frontend presents normal account registration and password login; OpenIM admin credentials and IM tokens are handled by the local API server.

## Run

```powershell
npm install
npm run dev
```

Open `http://127.0.0.1:5173/`.

## Basic Flow

1. Register an account with letters, numbers, or underscores, for example `zeno001`.
2. Register another account in another browser profile, or use an existing account.
3. Log in.
4. Enter the other account in the conversation box and send a message.

## API Configuration

The local API defaults to the deployed OpenIM server:

- `OPENIM_API_ADDR=http://192.168.31.199:10002`
- `OPENIM_WS_ADDR=ws://192.168.31.199:10001`
- `OPENIM_ADMIN_USER_ID=imAdmin`
- `OPENIM_ADMIN_SECRET=<your-openim-admin-secret>`

Override these as environment variables before `npm run dev` when deploying elsewhere.

Local Windows example:

```powershell
$env:OPENIM_ADMIN_SECRET="<your-openim-admin-secret>"
npm run dev
```
