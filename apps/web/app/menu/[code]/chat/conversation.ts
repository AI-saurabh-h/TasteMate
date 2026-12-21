export interface Recognition {
  lang: string;
  start(): void;
  abort(): void;
  onresult: (event: {
    results: ArrayLike<ArrayLike<{ transcript: string }>>;
  }) => void;
  onerror: (event: { error: string }) => void;
  onend: () => void;
}
type Engine = new () => Recognition;
export function browserEngine() {
  const browser = window as Window & {
    SpeechRecognition?: Engine;
    webkitSpeechRecognition?: Engine;
  };
  return browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
}

export function conversation(
  Engine: Engine,
  ask: (
    text: string,
  ) => Promise<string | { reply: string; audio?: string } | undefined>,
  status: (text: string) => void,
  finish: (message: string) => void,
  lang = "en-IN",
) {
  const hi = lang === "hi-IN";
  const mr = lang === "mr-IN";
  let active = true;
  let player: HTMLAudioElement | undefined;
  let mic: Recognition | undefined;
  function stop(message = "") {
    if (!active) return;
    active = false;
    mic?.abort();
    player?.pause();
    player = undefined;
    window.speechSynthesis.cancel();
    finish(message);
  }
  function listen() {
    if (!active) return;
    try {
      const input = new Engine();
      mic = input;
      input.lang = lang;
      let text = "";
      input.onresult = (event) => {
        text = event.results[0]?.[0]?.transcript.trim() ?? "";
      };
      input.onerror = (event) =>
        stop(
          event.error === "not-allowed"
            ? hi
              ? "माइक की अनुमति दें या नीचे लिखें।"
              : mr
                ? "माइक वापरण्याची परवानगी द्या किंवा खाली लिहा."
                : "Allow microphone access or type below."
            : hi
              ? "साफ़ सुनाई नहीं दिया। फिर बोलें या नीचे लिखें।"
              : mr
                ? "नीट ऐकू आलं नाही. पुन्हा बोला किंवा खाली लिहा."
                : "I couldn’t hear you. Try again or type below.",
        );
      input.onend = () => {
        if (!active || mic !== input) return;
        mic = undefined;
        if (!text || text.length > 500) {
          stop(
            hi
              ? "छोटा सवाल पूछें या नीचे लिखें।"
              : mr
                ? "छोटा प्रश्न विचारा किंवा खाली लिहा."
                : "Try a shorter question or type below.",
          );
          return;
        }
        if (
          /^(stop|stop listening|end voice|थांबा|थांब|बंद करा|रुको|रुकिए|बंद करो|बंद कर दो)[.!?।]?$/i.test(
            text,
          )
        ) {
          stop();
          return;
        }
        status(
          hi ? "मेन्यू देख रही हूँ…" : mr ? "मेनू पाहत आहे…" : "Checking the menu…",
        );
        void ask(text)
          .then((reply) => {
            if (!active) return;
            if (!reply) {
              stop();
              return;
            }
            status(hi ? "बोल रही हूँ…" : mr ? "बोलत आहे…" : "Speaking…");
            const text = typeof reply === "string" ? reply : reply.reply;
            const audio = typeof reply === "string" ? undefined : reply.audio;
            let started = false;
            const fallback = () => {
              if (!active || started) return;
              started = true;
              player = undefined;
              const speech = new SpeechSynthesisUtterance(
                text.replace(
                  /₹([\d,]+(?:\.\d+)?)/g,
                  mr || hi ? "$1 रुपये" : "$1 rupees",
                ),
              );
              speech.lang = lang;
              speech.onend = listen;
              speech.onerror = () =>
                stop("Audio unavailable. Read the reply below.");
              window.speechSynthesis.speak(speech);
            };
            if (!audio || typeof Audio === "undefined") {
              fallback();
              return;
            }
            const current = new Audio("data:audio/mpeg;base64," + audio);
            player = current;
            current.onended = () => {
              if (player !== current) return;
              player = undefined;
              listen();
            };
            current.onerror = fallback;
            void current.play().catch(fallback);
          })
          .catch(() =>
            stop(
              hi
                ? "फिर कोशिश करें।"
                : mr
                  ? "पुन्हा प्रयत्न करा."
                  : "Voice paused. Please try again.",
            ),
          );
      };
      input.start();
      status(hi ? "माइक शुरू हो रहा है…" : mr ? "माइक सुरू होत आहे…" : "Listening…");
    } catch {
      stop("Microphone unavailable. Type your question below.");
    }
  }
  return { listen, stop };
}
