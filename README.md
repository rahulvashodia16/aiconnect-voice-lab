# Voice Lab

[Try the demo](https://rahulvashodia16.github.io/aiconnect-voice-lab/) · [Test runs](https://github.com/rahulvashodia16/aiconnect-voice-lab/actions/workflows/verify.yml) · [Public benchmark](https://github.com/rahulvashodia16/voice-latency/tree/b38f2dba94f033d78f63a5d1fe901b0d8839a230/results/interview)

A caller asked when the aquarium opens. LiveKit and Pipecat both heard the question correctly. Both started answering within 333 ms and gave the last admission time. A latency dashboard alone gives both replies a pass.

Voice Lab lets you inspect the transcript, the expected fact and both timings. I used [TensorPass AI Connect](https://github.com/tensorpass/aiconnect) to make the same evidence available to a visitor’s own AI.

## A 30-second tour

1. Open the demo on **Aquarium · Q2**. Click **Run local replay**. The SDK calls a read-only tool in your browser. A scripted provider explains the result without using a model, account or network request.
2. Expand **Inspect tool data**. Compare the expected 9 am opening time with the reply. Select **→** for Q3. The same reply answers this next question correctly.
3. Change the deadline to **330 ms**. Of 40 replies, 25 beat the deadline and 24 of those also answered correctly. At 500 ms the counts are 40 and 38.
4. Optional — choose **Use my AI**, connect AI Wallet with a tool-capable model and select **Ask my AI**. Try asking “Did speech recognition explain this miss?” First-time users can return to replay at any point.

## How it works

[The tool and provider](src/lab.ts) implement the SDK’s `ToolSource` and `ProviderSession` interfaces. Both modes use `runConversation`. The one tool `read_voice_turn` takes no arguments. It returns the selected pair and aggregate scores computed in the browser. The model cannot select a different row or change a score. The app withholds text until the tool returns that evidence. A model can still misinterpret the result, so you can compare its explanation to the original record.

[The page](src/main.ts) creates the AI Connect client on demand. Approving the site alone sends no question. Each question starts a fresh conversation. The live path can send your question and the public tool result to your chosen provider, with usage subject to your plan. Switching questions, changing the deadline or pressing Stop cancels the request and clears any partial answer. The demo uses the wallet path only. It has no TensorPass site key, free inference or hosted sign-in. The SDK logs a missing-key warning when you switch to wallet mode.

## Run the checks

Use Node 22.18 or newer on the Node 22 line.

```sh
npm ci
npm run dev
```

In another terminal, run the production build and checks.

```sh
npm test
npm run build
npx playwright install --only-shell chromium
npm run test:browser
```

[Node tests](tests/score.test.mjs) check the scoring boundary, tool inputs, evidence requirement and all 20 replays. [Chromium tests](tests/wallet.spec.mjs) run the production bundle with a simulated wallet at the browser boundary. They exercise streaming, consent refusal, missing accounts, provider failure and cancellation. No paid credentials are needed. [CI](.github/workflows/verify.yml) checks AI Connect 0.1.25 and 0.1.26 before deploying the 0.1.26 build.

## Reproduce the data

Two synthetic callers asked 20 questions in Chromium on one Mac. Each question ran once on LiveKit and once on Pipecat. The gap runs from the caller’s last spoken sound to the first audible reply. Timing includes the two wrong replies. The median is the average of the middle two gaps and p95 is the nearest-rank 95th percentile. A useful reply needs the original positive content verdict and a gap of at least zero and strictly less than the chosen deadline.

The [extractor](extract.py) takes only the gallery and aquarium calls. It checks alignment and requires matching transcripts and judgments for each pair before storing one copy. The two frameworks share the same answer in every pair in this small dataset. These results describe the recorded runs only.

```sh
curl -fsSL https://raw.githubusercontent.com/rahulvashodia16/voice-latency/b38f2dba94f033d78f63a5d1fe901b0d8839a230/results/interview/turns.csv | python3 extract.py
git diff --exit-code -- src/turns.json
```

This independent demo includes AI Connect under its [Apache 2.0 license](public/AI-Connect-LICENSE.txt) and [notice](public/NOTICE.txt).
