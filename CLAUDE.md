# Language Rules

- Conversation with the user (replies, explanations, questions, plans, reports) must be in **Japanese**. This includes plan-mode plan files.
- Everything else must be in **English**: source code, identifiers, code comments, UI text, log/error messages, commit messages, documentation files (README, etc.), test names, and scripts.
- Exception: non-English text is allowed as test data (e.g. Unicode handling).

# Verification

- Before finishing a change, run what CI runs: `npm run lint`, `npm test`, `npm run test:py`, `npm run build`. For `serve.py` changes, also run `npm run test:serve`.
- `npm run test:py` needs `sympy` and `pytest` in the active Python.
- Browser tests are not in CI. For UI or worker changes, start `npm run dev` and run `npm run test:e2e` (needs Chrome; set `CHROME_PATH` if it is not in the default location).

# Project Notes

- The product name is **LogosCalc**. The repository, URLs and `logos-engine-*` storage keys keep the old name. Do not rename the keys: users would lose saved state.
- The source fingerprint is implemented in both `scripts/sourceFingerprint.mjs` and `serve.py`. Change them together.
- Plot detection in `src/utils/graphicsDetect.ts` is mirrored in `src/worker/python/tests/test_examples.py`. Change them together.
