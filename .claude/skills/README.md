# Firebase agent skills

Paper to Board was built with Claude Code. These three skills are Firebase's own
[agent skills](https://firebase.google.com/docs/ai-assistance/agent-skills), copied from
[firebase/agent-skills](https://github.com/firebase/agent-skills) at commit `99954a30898b`, so the
coding agent loads them whenever it works in this repository:

- `firebase-ai-logic-basics`: Firebase AI Logic, hybrid inference, structured output, App Check.
- `firebase-hosting-basics`: the `firebase.json` hosting configuration and deploys.
- `firebase-remote-config-basics`: changing model names without a new release.

They are Apache 2.0 (see `LICENSE-firebase-agent-skills`) and unchanged.
