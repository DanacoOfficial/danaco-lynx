# Danaco Lynx: Architecture overview

The diagram shows the main parts of the product and the direction of requests. It omits hosts, addresses and implementation details.

```mermaid
flowchart LR
    U([User])
    C0["Browser<br/><small>Chromium shell for Windows and Linux</small>"]
    C1["AI service<br/><small>assistant used by the browser</small>"]
    U --> C0
    C0 --> C1
```

| Part | Role |
|---|---|
| Browser | Chromium shell for Windows and Linux |
| AI service | assistant used by the browser |
