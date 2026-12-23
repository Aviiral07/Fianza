# Fianza Backend

Express + MongoDB REST API for Fianza authentication, Algorand wallet linking, rental agreements, SHA-256 evidence anchoring, and advisory AI damage assessments.

## Environment Variables

Copy `.env.example` to `.env` and fill in values:

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `MONGO_URI` | Yes | - | MongoDB connection string |
| `JWT_SECRET` | Yes | - | Signing key (`>= 32` characters) |
| `CORS_ORIGIN` | Yes | - | Comma-separated explicit origins (no `*`) |
| `COOKIE_SAMESITE` | No | `lax` | `lax`, `strict`, or `none` (`none` forces `secure: true`) |
| `SESSION_DAYS` | No | `7` | JWT/cookie lifetime in days |
| `TRUST_PROXY` | No | `0` | Reverse-proxy hop count |
| `RETURN_TOKEN_IN_BODY` | No | `false` | Include `token` in JSON auth responses |
| `CLOUDINARY_CLOUD_NAME` | Upload only | - | Cloudinary cloud name |
| `CLOUDINARY_API_KEY` | Upload only | - | Cloudinary API key |
| `CLOUDINARY_API_SECRET` | Upload only | - | Cloudinary API secret |
| `GEMINI_API_KEY` | AI only | - | Google Gemini API key |
| `AI_MODEL` | AI only | `gemini-2.5-flash` | Gemini model ID |

## Endpoints

### Health & Auth
- `GET /api/health`
- `POST /api/auth/register` (`name`, `email`, `password` 8-72 bytes, `role`: `tenant` | `landlord`)
- `POST /api/auth/login`
- `POST /api/auth/logout`
- `GET /api/auth/me`
- `PATCH /api/auth/me`
- `POST /api/auth/change-password`

### Wallet Linking
- `POST /api/wallet/challenge` (`{ address }`)
- `POST /api/wallet/link` (`{ address, signature }` — Ed25519 over `"MX" + message`)
- `DELETE /api/wallet`

### Agreements, Evidence & AI Reports
- `POST /api/agreements` (landlord; returns one-time `inviteCode`)
- `GET /api/agreements`
- `GET /api/agreements/:id`
- `PATCH /api/agreements/:id` (landlord, `pending` only)
- `POST /api/agreements/:id/invite` (landlord, `pending` only)
- `POST /api/agreements/accept` (tenant, `{ inviteCode }`)
- `POST /api/agreements/:id/cancel` (landlord)
- `POST /api/agreements/:id/escrow` (landlord, `{ appId }`)
- `POST /api/agreements/:id/evidence` (multipart `image` + `kind`: `move_in` | `move_out`)
- `GET /api/agreements/:id/evidence`
- `GET /api/agreements/:id/evidence/digest`
- `POST /api/agreements/:id/damage-report` (advisory AI report; rate limited 5/hour/user)
- `GET /api/agreements/:id/damage-report`
- `POST /api/uploads/images` (legacy upload returning `{ secure_url, sha256 }`)

## Running & Testing

```bash
npm ci
npm test
npm start
```

For cross-site deployment (e.g. GitHub Pages frontend + Render/Railway backend), set `COOKIE_SAMESITE=none`, `TRUST_PROXY=1`, and `CORS_ORIGIN=https://<your-frontend-origin>`.
