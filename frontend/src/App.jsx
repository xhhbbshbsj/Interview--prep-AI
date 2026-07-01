import { useState, useEffect, useRef, useCallback } from "react";
import { io } from "socket.io-client";

// Connect to your Node.js backend server
const socket = io("http://localhost:5000");

const QUESTIONS = [
  "Tell me about yourself and your background.",
  "What are your greatest strengths and how do they apply to this role?",
  "Describe a challenging project you worked on and how you overcame obstacles.",
  "Where do you see yourself in 5 years?",
  "Why do you want to work at this company?",
  "Explain a technical concept you recently learned.",
  "How do you handle pressure and tight deadlines?",
  "Tell me about a time you worked in a team and resolved a conflict.",
];

function VoiceWave({ active }) {
  const heights = [0.6, 1, 0.75, 1.2, 0.5, 0.9, 0.65, 1.1, 0.8, 0.55];
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 3, height: 28 }}>
      {heights.map((h, i) => (
        <div key={i} style={{
          width: 3, borderRadius: 4,
          background: active ? "#3b82f6" : "#cbd5e1",
          height: active ? `${h * 22}px` : "6px",
          transition: "height 0.15s ease",
          animation: active ? `wave ${0.5 + i * 0.07}s ease-in-out infinite alternate` : "none",
          transformOrigin: "center",
        }} />
      ))}
    </div>
  );
}

function AnimatedBar({ value, color }) {
  const [width, setWidth] = useState(0);
  useEffect(() => { const t = setTimeout(() => setWidth(value), 120); return () => clearTimeout(t); }, [value]);
  return (
    <div style={{ background: "#e8edf5", borderRadius: 8, height: 10, overflow: "hidden" }}>
      <div style={{ height: "100%", width: `${width}%`, background: color, borderRadius: 8, transition: "width 1s cubic-bezier(0.4,0,0.2,1)" }} />
    </div>
  );
}

function SentimentChart({ data }) {
  if (!data || data.length < 2) return (
    <div style={{ height: 100, display: "flex", alignItems: "center", justifyContent: "center", color: "#94a3b8", fontSize: 13 }}>Waiting for data…</div>
  );
  const W = 300, H = 100, PAD = 14;
  const maxV = Math.max(...data, 80);
  const pts = data.map((v, i) => {
    const x = PAD + (i / (data.length - 1)) * (W - PAD * 2);
    const y = H - PAD - (v / maxV) * (H - PAD * 2);
    return `${x},${y}`;
  });
  const area = `M${pts[0]} ` + pts.slice(1).map(p => `L${p}`).join(" ") + ` L${pts[pts.length - 1].split(",")[0]},${H - PAD} L${PAD},${H - PAD} Z`;
  const line = `M${pts[0]} ` + pts.slice(1).map(p => `L${p}`).join(" ");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: 100 }}>
      <defs>
        <linearGradient id="sg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#22c55e" stopOpacity="0.35" />
          <stop offset="100%" stopColor="#22c55e" stopOpacity="0.02" />
        </linearGradient>
      </defs>
      {[0, 25, 50, 75].map(v => {
        const y = H - PAD - (v / maxV) * (H - PAD * 2);
        return <line key={v} x1={PAD} y1={y} x2={W - PAD} y2={y} stroke="#e2e8f0" strokeWidth="1" />;
      })}
      <path d={area} fill="url(#sg)" />
      <path d={line} fill="none" stroke="#22c55e" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      {data.map((v, i) => {
        const [x, y] = pts[i].split(",").map(Number);
        return <circle key={i} cx={x} cy={y} r="3.5" fill="#22c55e" stroke="white" strokeWidth="1.5" />;
      })}
    </svg>
  );
}

export default function PrepAI() {
  const videoRef = useRef(null);
  const recognitionRef = useRef(null);
  const synthRef = useRef(null);

  const [phase, setPhase] = useState("landing");
  const [cameraOn, setCameraOn] = useState(false);
  const [stream, setStream] = useState(null);
  const [currentQ, setCurrentQ] = useState(0);
  const [answer, setAnswer] = useState("");
  const [interimText, setInterimText] = useState("");
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [loadingFeedback, setLoadingFeedback] = useState(false);
  const [scores, setScores] = useState({ confidence: 0, nervousness: 0, excitement: 0 });
  const [sentimentHistory, setSentimentHistory] = useState([]);
  const [muted, setMuted] = useState(false);
  const [allAnswers, setAllAnswers] = useState([]);
  const [finalReport, setFinalReport] = useState("");
  const [loadingReport, setLoadingReport] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [speechSupported] = useState(() => !!(window.SpeechRecognition || window.webkitSpeechRecognition));
  const timerRef = useRef(null);

  useEffect(() => { synthRef.current = window.speechSynthesis; }, []);

  const speakQuestion = useCallback((text) => {
    if (!synthRef.current) return;
    synthRef.current.cancel();
    const utt = new SpeechSynthesisUtterance(text);
    utt.rate = 0.9; utt.pitch = 1.05;
    utt.onstart = () => setIsSpeaking(true);
    utt.onend = () => setIsSpeaking(false);
    utt.onerror = () => setIsSpeaking(false);
    const voices = synthRef.current.getVoices();
    const preferred = voices.find(v => /Google US English|Samantha|Alex|Karen|Daniel/.test(v.name));
    if (preferred) utt.voice = preferred;
    synthRef.current.speak(utt);
  }, []);

  const stopListening = useCallback(() => {
    recognitionRef.current?.stop();
    setIsListening(false);
    setInterimText("");
  }, []);

  const startListening = useCallback(() => {
    synthRef.current?.cancel();
    setIsSpeaking(false);
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return;
    if (!recognitionRef.current) {
      const rec = new SR();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = "en-US";
      rec.onresult = (e) => {
        let interim = "", final = "";
        for (let i = e.resultIndex; i < e.results.length; i++) {
          if (e.results[i].isFinal) final += e.results[i][0].transcript + " ";
          else interim += e.results[i][0].transcript;
        }
        if (final) setAnswer(prev => prev + final);
        setInterimText(interim);
      };
      rec.onerror = (e) => { if (e.error !== "no-speech") setIsListening(false); };
      rec.onend = () => setInterimText("");
      recognitionRef.current = rec;
    }
    try { recognitionRef.current.start(); setIsListening(true); } catch { /* ignore */ }
  }, []);

  const startCamera = async () => {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      setStream(s);
      setCameraOn(true);
    } catch { 
      setCameraOn(false); 
    }
  };

  useEffect(() => {
    if (cameraOn && stream && videoRef.current) {
      videoRef.current.srcObject = stream;
    }
  }, [cameraOn, stream]);

  const stopCamera = () => {
    stream?.getTracks().forEach(t => t.stop());
    setStream(null); setCameraOn(false);
  };

  // ─── START OF NEW LIVE AI CONNECTION ───

  // 1. The Frame Grabber: Sends video snapshots to Node.js
  useEffect(() => {
    let frameInterval;

    if (cameraOn && videoRef.current) {
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d");

      frameInterval = setInterval(() => {
        if (videoRef.current && videoRef.current.readyState === 4) {
          canvas.width = 320;
          canvas.height = 240;
          ctx.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
          const base64Frame = canvas.toDataURL("image/jpeg", 0.5);
          
          socket.emit("video_frame", base64Frame);
        }
      }, 300); // 300ms = roughly 3 frames per second
    }

    return () => clearInterval(frameInterval);
  }, [cameraOn]);

  // 2. Listen for REAL AI data coming back from the backend
  useEffect(() => {
    const handleEmotionUpdate = (aiData) => {
      if (phase === "interview") {
        setScores({
          confidence: aiData.confidence,
          nervousness: aiData.nervousness,
          excitement: aiData.excitement
        });
        // We removed the setSentimentHistory line from here!
      }
    };

    socket.on("emotion_update", handleEmotionUpdate);
    return () => socket.off("emotion_update", handleEmotionUpdate);
  }, [phase]);

  // NEW: Send spoken words to the backend & update the line chart
  useEffect(() => {
    const currentText = answer + interimText;
    
    // Send the text to Node.js whenever the user speaks
    if (currentText.trim().length > 0) {
      socket.emit("speech_text", currentText);
    }
  }, [answer, interimText]);

  useEffect(() => {
    const handleTextSentiment = (aiData) => {
      if (phase === "interview") {
        setSentimentHistory(prev => {
          const newHistory = [...prev, aiData.sentiment];
          return newHistory.length > 14 ? newHistory.slice(newHistory.length - 14) : newHistory;
        });
      }
    };

    socket.on("text_sentiment_update", handleTextSentiment);
    return () => socket.off("text_sentiment_update", handleTextSentiment);
  }, [phase]);

  // ─── END OF NEW LIVE AI CONNECTION ───

  useEffect(() => {
    if (phase === "interview") {
      const stopTimer = setTimeout(() => {
        stopListening();
      }, 0);
      
      const speakTimer = setTimeout(() => speakQuestion(QUESTIONS[currentQ]), 400);
      
      return () => {
        clearTimeout(stopTimer);
        clearTimeout(speakTimer);
      };
    }
  }, [currentQ, phase, speakQuestion, stopListening]);

  const formatTime = s => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

  const getAIFeedback = async (question, ans) => {
    setLoadingFeedback(true); setFeedback("");
    try {
      // Pointing to YOUR Node.js server!
      const res = await fetch("http://localhost:5000/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: question, answer: ans })
      });
      const data = await res.json();
      setFeedback(data.feedback);
    } catch { 
      setFeedback("Great attempt! Keep practicing with the STAR method: Situation, Task, Action, Result."); 
    }
    setLoadingFeedback(false);
  };

  const handleNextQuestion = async () => {
    stopListening();
    const finalAnswer = answer + interimText;
    setAllAnswers(prev => [...prev, { q: QUESTIONS[currentQ], a: finalAnswer, score: scores.confidence }]);
    
    // Call our new backend logic
    await getAIFeedback(QUESTIONS[currentQ], finalAnswer);
    
    if (currentQ < QUESTIONS.length - 1) {
      setCurrentQ(q => q + 1);
      setAnswer(""); setInterimText("");
    }
  };

  const handleEndInterview = async () => {
    clearInterval(timerRef.current);
    stopListening(); synthRef.current?.cancel();
    stopCamera(); setLoadingReport(true); setPhase("results");
    
    const summary = allAnswers.map((a, i) => `Q${i + 1}: ${a.q}\nA: ${a.a || "(skipped)"}`).join("\n\n");
    
    try {
      // Pointing to YOUR Node.js server!
      const res = await fetch("http://localhost:5000/api/report", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ summary: summary, averageConfidence: scores.confidence })
      });
      const data = await res.json();
      setFinalReport(data.report);
    } catch { 
      setFinalReport("Excellent effort! Focus on structuring answers with the STAR method and you'll shine in real interviews."); 
    }
    setLoadingReport(false);
  };

  const startInterview = async () => {
    await startCamera();
    setPhase("interview"); setCurrentQ(0); setAnswer(""); setFeedback(""); setAllAnswers([]); setElapsed(0);
  };

  const reset = () => {
    synthRef.current?.cancel(); stopListening();
    setPhase("landing"); setFeedback(""); setAllAnswers([]);
    setScores({ confidence: 0, nervousness: 0, excitement: 0 });
    setSentimentHistory([]); setElapsed(0); setFinalReport("");
    recognitionRef.current = null;
  };

  const displayAnswer = answer + (interimText || "");

  if (phase === "landing") return (
    <div style={{ minHeight: "100vh", background: "linear-gradient(135deg, #0f172a 0%, #1e3a5f 50%, #0f172a 100%)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", fontFamily: "'Segoe UI', sans-serif", padding: 24 }}>
      <style>{`@import url('https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;600;700;800&display=swap'); *{box-sizing:border-box}`}</style>
      <div style={{ textAlign: "center", maxWidth: 620 }}>
        <div style={{ display: "inline-flex", alignItems: "center", gap: 10, background: "rgba(59,130,246,0.15)", border: "1px solid rgba(59,130,246,0.3)", borderRadius: 40, padding: "6px 18px", marginBottom: 28 }}>
          <div style={{ width: 8, height: 8, borderRadius: "50%", background: "#22c55e", boxShadow: "0 0 6px #22c55e" }} />
          <span style={{ color: "#93c5fd", fontSize: 13, fontWeight: 600, letterSpacing: 1 }}>AI-POWERED MOCK INTERVIEWS</span>
        </div>
        <h1 style={{ fontFamily: "'Plus Jakarta Sans', sans-serif", fontSize: "clamp(2.2rem, 6vw, 3.8rem)", fontWeight: 800, color: "white", margin: "0 0 16px", lineHeight: 1.1 }}>
          Ace Your Next<br /><span style={{ background: "linear-gradient(90deg, #3b82f6, #22c55e)", WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent" }}>Interview</span> with PrepAI
        </h1>
        <p style={{ color: "#94a3b8", fontSize: 17, lineHeight: 1.7, margin: "0 0 36px" }}>
          AI reads questions aloud. You answer with your voice. Get real-time emotion analysis, confidence scoring, and personalized coaching.
        </p>
        <div style={{ display: "flex", gap: 12, justifyContent: "center", flexWrap: "wrap", marginBottom: 40 }}>
          {["🎯 Smart Questions", "🔊 AI Reads Aloud", "🎙️ Voice Answers", "📊 Emotion AI", "💡 Instant Feedback"].map(f => (
            <div key={f} style={{ background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 12, padding: "7px 14px", color: "#e2e8f0", fontSize: 13, fontWeight: 500 }}>{f}</div>
          ))}
        </div>
        {!speechSupported && (
          <div style={{ background: "rgba(251,191,36,0.12)", border: "1px solid rgba(251,191,36,0.3)", borderRadius: 12, padding: "10px 20px", marginBottom: 20, color: "#fbbf24", fontSize: 13 }}>
            ⚠️ Voice recognition not available in this browser. You can still type your answers manually.
          </div>
        )}
        <button onClick={startInterview} style={{ background: "linear-gradient(135deg, #3b82f6, #1d4ed8)", color: "white", border: "none", borderRadius: 14, padding: "16px 48px", fontSize: 17, fontWeight: 700, cursor: "pointer", boxShadow: "0 8px 32px rgba(59,130,246,0.4)" }}>
          🎙️ Start Mock Interview
        </button>
        <p style={{ color: "#475569", fontSize: 12, marginTop: 14 }}>Camera, microphone & speaker access required</p>
      </div>
    </div>
  );

  if (phase === "results") return (
    <div style={{ minHeight: "100vh", background: "linear-gradient(135deg, #0f172a 0%, #1e3a5f 100%)", fontFamily: "'Segoe UI', sans-serif", padding: "32px 16px" }}>
      <div style={{ maxWidth: 800, margin: "0 auto" }}>
        <div style={{ textAlign: "center", marginBottom: 32 }}>
          <div style={{ fontSize: 52, marginBottom: 8 }}>🎉</div>
          <h2 style={{ fontFamily: "'Plus Jakarta Sans', sans-serif", color: "white", fontSize: 28, fontWeight: 800, margin: "0 0 8px" }}>Interview Complete!</h2>
          <p style={{ color: "#64748b", fontSize: 15 }}>Here's your performance report</p>
        </div>
        <div style={{ background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 20, padding: 28, marginBottom: 24 }}>
          <div style={{ display: "flex", gap: 16, flexWrap: "wrap", marginBottom: 24 }}>
            {[{ label: "Confidence", value: `${scores.confidence}%`, color: "#3b82f6" }, { label: "Questions", value: `${allAnswers.length}/${QUESTIONS.length}`, color: "#22c55e" }, { label: "Duration", value: formatTime(elapsed), color: "#a78bfa" }].map(m => (
              <div key={m.label} style={{ flex: 1, minWidth: 130, background: "rgba(255,255,255,0.06)", borderRadius: 14, padding: "16px 20px", textAlign: "center" }}>
                <div style={{ color: m.color, fontSize: 26, fontWeight: 800 }}>{m.value}</div>
                <div style={{ color: "#64748b", fontSize: 13, marginTop: 4 }}>{m.label}</div>
              </div>
            ))}
          </div>
          <h3 style={{ color: "#e2e8f0", fontWeight: 700, marginBottom: 12 }}>AI Performance Report</h3>
          {loadingReport ? <div style={{ color: "#64748b", fontSize: 14 }}>Generating your personalized report… ✨</div> : (
            <div style={{ color: "#94a3b8", fontSize: 15, lineHeight: 1.8, whiteSpace: "pre-wrap" }}>{finalReport}</div>
          )}
        </div>
        {allAnswers.length > 0 && (
          <div style={{ background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 20, padding: 28, marginBottom: 24 }}>
            <h3 style={{ color: "#e2e8f0", fontWeight: 700, marginBottom: 16 }}>Your Answers</h3>
            {allAnswers.map((a, i) => (
              <div key={i} style={{ marginBottom: 18, paddingBottom: 18, borderBottom: i < allAnswers.length - 1 ? "1px solid rgba(255,255,255,0.07)" : "none" }}>
                <div style={{ color: "#3b82f6", fontWeight: 600, fontSize: 14, marginBottom: 4 }}>Q{i + 1}: {a.q}</div>
                <div style={{ color: "#94a3b8", fontSize: 14, lineHeight: 1.6 }}>{a.a || <em>No answer provided</em>}</div>
              </div>
            ))}
          </div>
        )}
        <div style={{ textAlign: "center" }}>
          <button onClick={reset} style={{ background: "linear-gradient(135deg, #3b82f6, #1d4ed8)", color: "white", border: "none", borderRadius: 12, padding: "14px 36px", fontSize: 16, fontWeight: 700, cursor: "pointer" }}>🔄 Practice Again</button>
        </div>
      </div>
    </div>
  );

  return (
    <div style={{ minHeight: "100vh", background: "#f0f4f8", fontFamily: "'Segoe UI', sans-serif" }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@600;700;800&display=swap');
        *{box-sizing:border-box}
        @keyframes pulse{0%,100%{opacity:1}50%{opacity:0.3}}
        @keyframes wave{from{transform:scaleY(0.4)}to{transform:scaleY(1)}}
        @keyframes ripple{0%{transform:scale(1);opacity:0.7}100%{transform:scale(2.2);opacity:0}}
        @keyframes spin{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}
        @keyframes glow{0%,100%{box-shadow:0 0 0 0 rgba(34,197,94,0.4)}50%{box-shadow:0 0 0 8px rgba(34,197,94,0)}}
      `}</style>

      {/* Header */}
      <div style={{ background: "linear-gradient(90deg, #2563eb, #1d4ed8)", padding: "0 20px", height: 52, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div style={{ width: 28, height: 28, background: "rgba(255,255,255,0.2)", borderRadius: 7, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 14 }}>🎯</div>
          <span style={{ color: "white", fontWeight: 700, fontSize: 15, fontFamily: "'Plus Jakarta Sans', sans-serif" }}>PrepAI Mock Interview</span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          {isSpeaking && (
            <span style={{ color: "#bfdbfe", fontSize: 12, background: "rgba(255,255,255,0.1)", borderRadius: 20, padding: "3px 10px", display: "flex", alignItems: "center", gap: 5 }}>
              <span style={{ animation: "pulse 1s infinite" }}>🔊</span> AI Speaking…
            </span>
          )}
          {isListening && (
            <span style={{ color: "#86efac", fontSize: 12, background: "rgba(34,197,94,0.2)", borderRadius: 20, padding: "3px 10px", display: "flex", alignItems: "center", gap: 5 }}>
              <span style={{ width: 6, height: 6, borderRadius: "50%", background: "#22c55e", display: "inline-block", animation: "pulse 0.8s infinite" }} /> Listening
            </span>
          )}
          <span style={{ color: "rgba(255,255,255,0.8)", fontSize: 13 }}>⏱ {formatTime(elapsed)}</span>
          <span style={{ color: "rgba(255,255,255,0.8)", fontSize: 13 }}>Q{currentQ + 1}/{QUESTIONS.length}</span>
          <button onClick={handleEndInterview} style={{ background: "rgba(255,255,255,0.15)", color: "white", border: "1px solid rgba(255,255,255,0.3)", borderRadius: 8, padding: "5px 14px", fontSize: 13, cursor: "pointer", fontWeight: 600 }}>End</button>
        </div>
      </div>

      <div style={{ display: "flex", height: "calc(100vh - 52px)", overflow: "hidden" }}>

        {/* ── LEFT: Video + controls ── */}
        <div style={{ flex: "0 0 55%", display: "flex", flexDirection: "column", padding: 18, gap: 14, background: "#e8eef6" }}>
          <div style={{ flex: 1, background: "#1a1a2e", borderRadius: 16, overflow: "hidden", position: "relative", minHeight: 0 }}>
            {cameraOn ? (
              <video ref={videoRef} autoPlay muted={muted} playsInline style={{ width: "100%", height: "100%", objectFit: "cover" }} />
            ) : (
              <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", flexDirection: "column", gap: 12 }}>
                <div style={{ fontSize: 48 }}>📷</div>
                <div style={{ color: "#64748b", fontSize: 14 }}>Camera unavailable</div>
                <button onClick={startCamera} style={{ background: "#3b82f6", color: "white", border: "none", borderRadius: 8, padding: "8px 20px", cursor: "pointer", fontSize: 13 }}>Enable Camera</button>
              </div>
            )}
            {/* LIVE badge */}
            <div style={{ position: "absolute", top: 12, left: 12, background: "rgba(239,68,68,0.9)", color: "white", borderRadius: 6, padding: "3px 10px", fontSize: 11, fontWeight: 700, display: "flex", alignItems: "center", gap: 5 }}>
              <span style={{ width: 6, height: 6, borderRadius: "50%", background: "white", display: "inline-block", animation: "pulse 1s infinite" }} />LIVE
            </div>

            {/* Listening overlay */}
            {isListening && (
              <div style={{ position: "absolute", bottom: 14, left: "50%", transform: "translateX(-50%)", background: "rgba(0,0,0,0.75)", backdropFilter: "blur(8px)", borderRadius: 30, padding: "9px 22px", display: "flex", alignItems: "center", gap: 12, border: "1px solid rgba(34,197,94,0.4)" }}>
                <div style={{ position: "relative", width: 20, height: 20, flexShrink: 0 }}>
                  <div style={{ position: "absolute", inset: 0, borderRadius: "50%", background: "rgba(34,197,94,0.5)", animation: "ripple 1.2s infinite" }} />
                  <div style={{ position: "absolute", inset: "20%", borderRadius: "50%", background: "#22c55e" }} />
                </div>
                <VoiceWave active={true} />
                <span style={{ color: "white", fontSize: 13, fontWeight: 600 }}>Recording your answer…</span>
              </div>
            )}

            {/* AI Speaking overlay */}
            {isSpeaking && !isListening && (
              <div style={{ position: "absolute", bottom: 14, left: "50%", transform: "translateX(-50%)", background: "rgba(37,99,235,0.85)", backdropFilter: "blur(8px)", borderRadius: 30, padding: "9px 22px", display: "flex", alignItems: "center", gap: 12, border: "1px solid rgba(96,165,250,0.4)" }}>
                <span style={{ fontSize: 18 }}>🤖</span>
                <VoiceWave active={true} />
                <span style={{ color: "white", fontSize: 13, fontWeight: 600 }}>AI asking question…</span>
              </div>
            )}
          </div>

          {/* Control buttons */}
          <div style={{ display: "flex", gap: 10 }}>
            <button onClick={() => setMuted(m => !m)} style={{ flex: 1, background: muted ? "#ef4444" : "white", color: muted ? "white" : "#374151", border: "1px solid #d1d5db", borderRadius: 10, padding: "10px 0", fontSize: 13, fontWeight: 600, cursor: "pointer" }}>
              {muted ? "🔇 Unmute" : "🎙️ Mute"}
            </button>

            {/* Voice Record button */}
            {speechSupported && (
              <button
                onClick={isListening ? stopListening : startListening}
                disabled={isSpeaking}
                style={{
                  flex: 2,
                  background: isListening
                    ? "linear-gradient(135deg, #22c55e, #16a34a)"
                    : isSpeaking
                    ? "#94a3b8"
                    : "linear-gradient(135deg, #0ea5e9, #0284c7)",
                  color: "white", border: "none", borderRadius: 10, padding: "10px 0",
                  fontSize: 13, fontWeight: 700,
                  cursor: isSpeaking ? "not-allowed" : "pointer",
                  display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
                  animation: isListening ? "glow 1.5s infinite" : "none",
                  transition: "background 0.3s",
                }}>
                {isListening
                  ? <><div style={{ width: 10, height: 10, borderRadius: 3, background: "white" }} /> Stop Recording</>
                  : isSpeaking
                  ? "⏳ Wait for question…"
                  : <><span>🎙</span> Start Voice Answer</>
                }
              </button>
            )}

            <button onClick={handleEndInterview} style={{ flex: 1, background: "linear-gradient(135deg, #ef4444, #dc2626)", color: "white", border: "none", borderRadius: 10, padding: "10px 0", fontSize: 13, fontWeight: 600, cursor: "pointer" }}>
              ⏹ End
            </button>
          </div>
        </div>

        {/* ── RIGHT: Analysis + Q&A ── */}
        <div style={{ flex: 1, display: "flex", flexDirection: "column", padding: 18, gap: 12, overflowY: "auto", background: "#f8fafc" }}>

          {/* Emotion Card */}
          <div style={{ background: "white", borderRadius: 16, padding: 16, boxShadow: "0 2px 12px rgba(0,0,0,0.06)" }}>
            <div style={{ fontWeight: 700, color: "#374151", fontSize: 11, marginBottom: 10, letterSpacing: 0.5, textTransform: "uppercase" }}>🧠 AI Emotion Analysis</div>
            <div style={{ textAlign: "center", marginBottom: 10 }}>
              <span style={{ fontSize: 14, color: "#374151", fontWeight: 600 }}>Confidence Score: </span>
              <span style={{ fontSize: 18, fontWeight: 800, color: "#22c55e" }}>{scores.confidence}%</span>
            </div>
            <AnimatedBar value={scores.confidence} color="linear-gradient(90deg, #3b82f6, #2563eb)" />
            <div style={{ marginTop: 10 }}>
              <div style={{ fontSize: 11, color: "#6b7280", fontWeight: 600, marginBottom: 4 }}>Sentiment Over Time</div>
              <SentimentChart data={sentimentHistory} />
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 8 }}>
              {[{ label: "Confidence", val: scores.confidence, color: "#3b82f6" }, { label: "Nervousness", val: scores.nervousness, color: "#ef4444" }, { label: "Excitement", val: scores.excitement, color: "#8b5cf6" }].map(e => (
                <div key={e.label}>
                  <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 3 }}>
                    <span style={{ fontSize: 12, color: "#374151", fontWeight: 500 }}>{e.label}</span>
                    <span style={{ fontSize: 12, color: "#6b7280" }}>{e.val}%</span>
                  </div>
                  <AnimatedBar value={e.val} color={e.color} />
                </div>
              ))}
            </div>
          </div>

          {/* Question card */}
          <div style={{ background: "linear-gradient(135deg, #eff6ff, #dbeafe)", border: "1px solid #bfdbfe", borderRadius: 14, padding: 14 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: "#3b82f6", letterSpacing: 0.5, textTransform: "uppercase" }}>Question {currentQ + 1}</span>
              <button onClick={() => speakQuestion(QUESTIONS[currentQ])} style={{ background: "rgba(59,130,246,0.12)", border: "none", borderRadius: 6, padding: "3px 10px", fontSize: 11, color: "#2563eb", cursor: "pointer", fontWeight: 600 }}>🔊 Replay</button>
            </div>
            <div style={{ color: "#1e40af", fontWeight: 600, fontSize: 14, lineHeight: 1.6 }}>{QUESTIONS[currentQ]}</div>
          </div>

          {/* Answer area */}
          <div style={{ background: "white", borderRadius: 14, padding: 14, boxShadow: "0 2px 12px rgba(0,0,0,0.06)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
              <span style={{ fontSize: 11, color: "#6b7280", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.4 }}>Your Answer</span>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <VoiceWave active={isListening} />
                <span style={{ fontSize: 11, color: isListening ? "#22c55e" : "#94a3b8", fontWeight: 600 }}>
                  {isListening ? "● Recording" : speechSupported ? "Voice ready" : "Type below"}
                </span>
              </div>
            </div>

            {/* Live transcript display */}
            <div style={{
              minHeight: 72, border: `1.5px solid ${isListening ? "#22c55e" : "#e2e8f0"}`, borderRadius: 10, padding: "10px 12px",
              fontSize: 14, color: "#374151", lineHeight: 1.7,
              background: isListening ? "#f0fdf4" : "#fafafa",
              transition: "border-color 0.3s, background 0.3s",
            }}>
              {answer || interimText
                ? <>{answer}<span style={{ color: "#94a3b8", fontStyle: "italic" }}>{interimText}</span>{isListening && <span style={{ animation: "pulse 1s infinite", color: "#22c55e" }}> |</span>}</>
                : <span style={{ color: "#94a3b8" }}>{speechSupported ? "Press 🎙 Start Voice Answer and speak, or type below…" : "Type your answer below…"}</span>
              }
            </div>

            {/* Typing fallback */}
            <textarea
              value={answer}
              onChange={e => setAnswer(e.target.value)}
              placeholder="Or type your answer here…"
              rows={2}
              style={{ width: "100%", marginTop: 8, border: "1px solid #e2e8f0", borderRadius: 8, padding: "8px 12px", fontSize: 13, color: "#374151", resize: "none", outline: "none", fontFamily: "inherit", lineHeight: 1.5, transition: "border-color 0.2s", background: "white" }}
              onFocus={e => e.target.style.borderColor = "#3b82f6"}
              onBlur={e => e.target.style.borderColor = "#e2e8f0"}
            />

            <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
              {displayAnswer && (
                <button onClick={() => { setAnswer(""); setInterimText(""); }} style={{ background: "white", color: "#64748b", border: "1px solid #e2e8f0", borderRadius: 8, padding: "10px 14px", fontSize: 13, cursor: "pointer", fontWeight: 600, whiteSpace: "nowrap" }}>✕ Clear</button>
              )}
              <button
                onClick={handleNextQuestion}
                disabled={loadingFeedback}
                style={{
                  flex: 1, color: "white", border: "none", borderRadius: 10, padding: "11px 0", fontSize: 14, fontWeight: 700,
                  cursor: loadingFeedback ? "not-allowed" : "pointer",
                  background: loadingFeedback ? "#94a3b8" : "linear-gradient(135deg, #3b82f6, #1d4ed8)",
                  display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
                }}>
                {loadingFeedback
                  ? <><span style={{ width: 14, height: 14, border: "2px solid rgba(255,255,255,0.4)", borderTopColor: "white", borderRadius: "50%", display: "inline-block", animation: "spin 0.8s linear infinite" }} />Analyzing…</>
                  : currentQ < QUESTIONS.length - 1 ? "Submit & Next →" : "Submit Final Answer ✓"
                }
              </button>
            </div>
          </div>

          {/* AI Feedback */}
          {(feedback || loadingFeedback) && (
            <div style={{ background: "linear-gradient(135deg, #f0fdf4, #dcfce7)", border: "1px solid #bbf7d0", borderRadius: 14, padding: 14 }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: "#16a34a", letterSpacing: 0.5, marginBottom: 6, textTransform: "uppercase" }}>💡 AI Feedback</div>
              {loadingFeedback
                ? <div style={{ color: "#6b7280", fontSize: 14 }}>Analyzing your response… ✨</div>
                : <div style={{ color: "#166534", fontSize: 14, lineHeight: 1.7 }}>{feedback}</div>
              }
            </div>
          )}
        </div>
      </div>
    </div>
  );
}