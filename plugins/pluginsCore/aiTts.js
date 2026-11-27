const axios = require("axios");
const FormData = require("form-data");

const AI_TTS_VOICES = Object.freeze([
  "nova",
  "alloy",
  "ash",
  "coral",
  "echo",
  "fable",
  "onyx",
  "sage",
  "shimmer",
]);

function getVoice(voice) {
  if (!voice) return "coral";
  const v = String(voice).toLowerCase();
  return AI_TTS_VOICES.includes(v) ? v : "coral";
}

async function aiTTS(text, voice = "coral", speed = "1.00") {
  if (!text) return { error: "No text provided" };
  const selectedVoice = getVoice(voice);
  const formData = new FormData();
  formData.append("msg", text);
  formData.append("lang", selectedVoice);
  formData.append("speed", String(speed || "1.00"));
  formData.append("source", "ttsmp3");
  try {
    const { data } = await axios.post("https://ttsmp3.com/makemp3_ai.php", formData, {
      headers: {
        ...formData.getHeaders(),
        Origin: "https://ttsmp3.com",
        Referer: "https://ttsmp3.com/",
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
      },
      timeout: 30000,
    });
    if (data?.Error === "Usage Limit exceeded") {
      return { error: "TTS API usage limit exceeded", response: data };
    }
    if (data?.Error === 0 && data?.URL) {
      return { url: data.URL, speaker: data.Speaker || selectedVoice };
    }
    return { error: "TTS generation failed", response: data };
  } catch (error) {
    return { error: error.message };
  }
}

module.exports = {
  aiTTS,
  AI_TTS_VOICES,
  getVoice,
};
