# Contributing to Meowave

Thanks for helping make the player better.

## Bug reports and ideas

Use [GitHub Issues](https://github.com/kotar1223/meowave/issues). A useful bug report includes:

- Meowave version or commit, operating system, and device type;
- steps to reproduce, what you expected, and what actually happened;
- relevant logs with secrets and personal information removed;
- for UI issues, a screenshot using non-sensitive or original demo content if possible.

Do not post account passwords, cookies, tokens, API keys, private messages, or personal media. For a potential security vulnerability, use GitHub's private security reporting if available; otherwise ask for an appropriate reporting channel without publishing exploit details.

## Development

1. Fork the repository, create a focused branch, and follow the [quick-start prerequisites](README.md#quick-start).
2. Run `npm ci` and `npm run dev` from the repository root.
3. Keep the change scoped. Add or update tests where behavior changes.
4. Run relevant checks before creating a pull request:

   ```sh
   npm run check:js
   npm run check
   npm run test:e2e
   ```

   If a check cannot run in your environment, say which one and why. For native playback and Android behavior, report the actual device or OS tested; a browser preview is not a native device test.

5. Open a pull request describing the change, how it was tested, and any remaining limitations.

See [Android build notes](docs/ANDROID.md), [provider setup and limits](docs/PROVIDERS.md), and [Supabase setup notes](supabase/README.md) for platform-specific work.

## Licensing and integrations

Only contribute code and assets that you have the right to provide. Mark third-party additions with their source, applicable license, required notices and any relevant changes. Do not copy another application's credentials, cookies, proprietary code, or private API access. Integrations should use authorized documented APIs and respect the user's choices and provider terms. Use test media you own or have explicit permission to use.

Original contributions proposed under the project license should be submitted with permission from their copyright holder. See [LICENSE](LICENSE) and [third-party notices](THIRD_PARTY_NOTICES.md).
