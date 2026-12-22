# Frontend

React + Vite client for Proste Fakty.

```bash
bun install
bun run dev
```

## Local voice demo

Run `bun run dev:mock` and open http://127.0.0.1:5174 in Chrome with WebGPU.
The demo preloads a fictional parking notice. Every file and question gets
fixed sample responses in the selected language. No document API is needed.

In Settings, choose English or Polish and select Senior (synthetic Skipper)
or Homie (CJ). Both voices share one model. The first download needs internet
access and uses about 241 MB. Once the voice is ready, open Documents,
explain the sample and click Read aloud.
Ask how much to pay to test answer playback. Use `bun run dev` for the real API.
