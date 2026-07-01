const http = require('http');
const cors = require('cors');
const { Server } = require('socket.io');
const { GoogleGenAI } = require('@google/genai');
require('dotenv').config();
const express = require('express');

const app = express();
app.use(cors({ origin: "http://localhost:5173" }));
// CRITICAL: This allows Express to read the JSON data React sends!
app.use(express.json()); 

// Initialize Gemini using the hidden .env file!
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

const server = http.createServer(app);
const io = new Server(server, {
    cors: {
        origin: "http://localhost:5173",
        methods: ["GET", "POST"]
    }
});

// ─── 1. REST API ROUTES FOR GENERATIVE AI ───

// Route to generate quick feedback after a question
app.post('/api/feedback', async (req, res) => {
    try {
        const { question, answer } = req.body;
        const prompt = `You are PrepAI, an expert interview coach. Give concise, constructive feedback (3-4 sentences) on the candidate's answer. Mention what was good, what could improve, and one specific tip. Be encouraging but honest.\n\nQuestion: "${question}"\nCandidate's Answer: "${answer || "(no answer provided)"}"`;

        const response = await ai.models.generateContent({
            model: 'gemini-2.5-flash',
            contents: prompt,
        });

        res.json({ feedback: response.text });
    } catch (error) {
        console.error("⚠️ Gemini Feedback Error:", error.message);
        res.json({ feedback: "Great attempt! Keep practicing with the STAR method." });
    }
});

// Route to generate the final interview report
app.post('/api/report', async (req, res) => {
    try {
        const { summary, averageConfidence } = req.body;
        const prompt = `You are PrepAI. Generate a brief interview performance report with: Overall Score (X/10), 3 Strengths, 3 Areas to Improve, and a Final Tip. Keep it motivating and practical.\n\nInterview transcript:\n${summary}\n\nAverage confidence score: ${averageConfidence}%`;

        const response = await ai.models.generateContent({
            model: 'gemini-2.5-flash',
            contents: prompt,
        });

        res.json({ report: response.text });
    } catch (error) {
        console.error("⚠️ Gemini Report Error:", error.message);
        res.json({ report: "Excellent effort! Focus on structuring answers with the STAR method." });
    }
});

// ─── 2. WEBSOCKET ROUTES FOR LIVE PYTHON AI ───

io.on('connection', (socket) => {
    console.log(`🟢 User connected: ${socket.id}`);

    // Listen for VIDEO FRAMES (Facial Emotion Analysis)
    socket.on('video_frame', async (frameData) => {
        try {
            const response = await fetch('http://127.0.0.1:5001/analyze_frame', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ image: frameData })
            });
            if (!response.ok) throw new Error(`Python Error ${response.status}`);
            const aiData = await response.json();
            socket.emit('emotion_update', aiData);
        } catch (error) { /* Ignore dropped frames to prevent terminal spam */ }
    });

    // Listen for LIVE SPEECH (Text Sentiment Analysis)
    socket.on('speech_text', async (textData) => {
        try {
            const response = await fetch('http://127.0.0.1:5001/analyze_text', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ text: textData })
            });
            if (!response.ok) throw new Error(`Python Error ${response.status}`);
            const aiData = await response.json();
            socket.emit('text_sentiment_update', aiData);
        } catch (error) { /* Ignore dropped text to prevent terminal spam */ }
    });

    socket.on('disconnect', () => {
        console.log(`🔴 User disconnected: ${socket.id}`);
    });
});

const PORT = 5000;
server.listen(PORT, () => {
    console.log(`🚀 Backend Server is running on http://localhost:${PORT}`);
});