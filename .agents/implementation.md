# Implementation ledger — agent-status (coder stage)

Contract: `.agents/requirements.md` §6.1 (WL-01…WL-17 = issues #5–#21).
Visual contract: `.agents/design.md` + `DESIGN.md`.

| Item | Issue | Status | Files | Validation |
|---|---|---|---|---|
| WL-01 | #5 | done | package.json, vitest.config.js, .gitignore | npm install clean; vitest runs |
| WL-02 | #6 | done | canvas-extension.json | validator pending (WL-15) |
| WL-03 | #7 | done | icon.svg | renders standalone |
| WL-04 | #8 | done | test/fixtures/*.json | JSON parse; live redacted + synthetic edge cases |
| WL-05 | #9 | done | test/host-double.js | used by all suites |
| WL-06 | #10 | done | extension.js, test/lifecycle.test.js, test/skeleton.test.js | 5 lifecycle tests green |
| WL-07 | #11 | done | extension.js classify(), test/classifier.test.js | 12 classifier tests green |
| WL-08 | #12 | done | extension.js normalizers, test/normalizers.test.js | normalizers suite green |
| WL-09 | #13 | done | extension.js fetchData projects mode, test/fetch.test.js | 12 tests green (RA7 mandatory included) |
| WL-10 | #14 | done | extension.js fetchFallbackMode, test/fetch.test.js | 10 tests green (B1/B2 mandatory included) |
| WL-11 | #15 | in progress | — | — |
| WL-12 | #16 | todo | — | — |
| WL-13 | #17 | todo | — | — |
| WL-14 | #18 | todo | — | — |
| WL-15 | #19 | todo | — | — |
| WL-16 | #20 | todo | — | — |
| WL-17 | #21 | todo | — | — |