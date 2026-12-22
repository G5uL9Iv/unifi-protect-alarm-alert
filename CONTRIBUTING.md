# Changing this project

**This project is not maintained.** Issues and pull requests are open, but they may never be answered or merged. The best way to change something is to make your own copy.

## Make it your own

The [MIT license](LICENSE) lets you use, change, publish and even sell your version. Keep the license text and copyright line with it.

1. Click **Fork** on GitHub.
2. Read [AGENTS.md](AGENTS.md). It explains the code, the rules and how to finish a change, for people and AI assistants alike.
3. Install and test. You need Node.js 22 or newer. The tests use a fake Twilio: no account, nothing is ever sent.

   ```bash
   npm install
   npm test
   ```

4. If you plan to look after your version, say so in its README and remove the "not maintained" notes.

[docs/ROADMAP.md](docs/ROADMAP.md) lists ideas and good first tasks.

## Opening an issue or pull request here

It can still help others who have the same problem.

- **Remove phone numbers, names, keys and your app's address** from logs and screenshots.
- For a problem, include the `CONFIG CHECK` lines, the answer `/alert` gave, and any Twilio error code.
- For a pull request, include a test and the documentation.
