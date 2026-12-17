// Free browser speech: SpeechRecognition (Edge/Chrome/Safari) for listening and
// speechSynthesis for reading things back. No service, no fees. Respects the
// same "sound off" switch the Dispatch Board's intro uses (localStorage
// sallee_intro_sound = "off" -- same website, so it's shared).

const Rec = typeof window !== "undefined" ? window.SpeechRecognition || window.webkitSpeechRecognition : null;
export const canListen = !!Rec;

export function soundOn() {
  try {
    return localStorage.getItem("sallee_intro_sound") !== "off";
  } catch {
    return true;
  }
}

let current = null;

export function stopListening() {
  if (current) {
    try {
      current.abort();
    } catch {
      // ignore
    }
    current = null;
  }
}

// Listens for one utterance. onInterim(text) gets live text while speaking.
// Resolves to the final text, or "" if nothing was heard. Rejects with
// err.code "not-allowed" when the microphone is blocked.
export function listenOnce(onInterim) {
  return new Promise((resolve, reject) => {
    if (!Rec) return resolve("");
    stopListening();
    try {
      window.speechSynthesis && window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
    const rec = new Rec();
    current = rec;
    rec.lang = "en-US";
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;
    let finalText = "";
    let failed = null;
    rec.onresult = (e) => {
      let interim = "";
      finalText = "";
      for (let k = 0; k < e.results.length; k++) {
        const r = e.results[k];
        if (r.isFinal) finalText += r[0].transcript;
        else interim += r[0].transcript;
      }
      if (onInterim) onInterim((finalText + interim).trim());
    };
    rec.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        failed = Object.assign(new Error("Microphone blocked"), { code: "not-allowed" });
      }
    };
    rec.onend = () => {
      if (current === rec) current = null;
      if (failed) reject(failed);
      else resolve(finalText.trim());
    };
    try {
      rec.start();
    } catch (err) {
      current = null;
      resolve("");
    }
  });
}

// Speaks text; resolves true when finished speaking, false if sound is off / unsupported.
export function say(text) {
  return new Promise((resolve) => {
    if (!soundOn() || typeof window === "undefined" || !window.speechSynthesis || typeof SpeechSynthesisUtterance === "undefined") {
      return resolve(false);
    }
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = "en-US";
      u.rate = 1.05;
      const v = (window.speechSynthesis.getVoices() || []).find(
        (x) => /^en/i.test(x.lang) && /natural|aria|jenny|samantha|google us/i.test(x.name)
      );
      if (v) u.voice = v;
      u.onend = () => resolve(true);
      u.onerror = () => resolve(false);
      window.speechSynthesis.speak(u);
    } catch {
      resolve(false);
    }
  });
}

export function isYes(text) {
  return /^(yes|yeah|yep|yup|sure|confirm|create|create it|build it|do it|go ahead|save|save it|link it|link|ok|okay|correct|thats right|sounds good)( please)?$/.test(
    normalize(text)
  );
}
export function isNo(text) {
  return /^(no|nope|cancel|never ?mind|stop|not now|skip|close)( it)?$/.test(normalize(text));
}

export function normalize(s) {
  return String(s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\ba\.\s?m\.?/g, "am")
    .replace(/\bp\.\s?m\.?/g, "pm")
    .replace(/&/g, " and ")
    .replace(/[’'`]/g, "")
    .replace(/(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)\s*-\s*(\d{1,2}\/\d{1,2})/g, "$1 through $2")
    .replace(/(\d)(st|nd|rd|th)\b/g, "$1")
    .replace(/[^a-z0-9:.\/\s]/g, " ")
    .replace(/(\D)\.|\.(\D)/g, "$1 $2")
    .replace(/\s+/g, " ")
    .trim();
}
