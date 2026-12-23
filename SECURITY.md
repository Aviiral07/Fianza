# Security Policy

## Reporting a Vulnerability

Please do **not** open a public GitHub issue for security vulnerabilities.
Report security issues privately to the repository maintainers with:
- Affected component (`fianza-contracts`, `fianza-backend`, or `fianza-frontend`)
- Steps to reproduce or proof-of-concept
- Potential impact

## Important Notice

- `FianzaEscrow` is a TestNet prototype. **Do not deploy to MainNet or lock real funds** without an independent smart contract security audit.
- Never commit `.env` files, `DEPLOYER_MNEMONIC`, `JWT_SECRET`, `CLOUDINARY_API_SECRET`, or `GEMINI_API_KEY`.
