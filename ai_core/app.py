from flask import Flask, request, jsonify
from flask_cors import CORS
import cv2
import numpy as np
import base64
from deepface import DeepFace
from textblob import TextBlob
import logging

app = Flask(__name__)
log = logging.getLogger('werkzeug')
log.setLevel(logging.ERROR)
CORS(app)

def decode_image(base64_string):
    # Strip the prefix "data:image/jpeg;base64,"
    header, encoded = base64_string.split(",", 1)
    img_data = base64.b64decode(encoded)
    np_arr = np.frombuffer(img_data, np.uint8)
    img = cv2.imdecode(np_arr, cv2.IMREAD_COLOR)
    return img
       
# ─── 1. VIDEO AI: Facial Expression Analysis ───
@app.route('/analyze_frame', methods=['POST'])
def analyze_frame():
    data = request.json
    if 'image' not in data:
        return jsonify({'error': 'No image provided'}), 400
    
    try:
        frame = decode_image(data['image'])
        
        # enforce_detection=False prevents crashes if a face isn't perfectly visible
        result = DeepFace.analyze(frame, actions=['emotion'], enforce_detection=False)
        
        if isinstance(result, list):
            result = result[0]
            
        emotions = result['emotion']
        
        confidence = int((emotions.get('happy', 0) * 0.7) + (emotions.get('neutral', 0) * 0.4) + 20)
        nervousness = int(emotions.get('fear', 0) + emotions.get('sad', 0))
        excitement = int((emotions.get('surprise', 0) * 0.8) + (emotions.get('happy', 0) * 0.3))
        
        confidence = min(100, max(0, confidence))
        nervousness = min(100, max(0, nervousness))
        excitement = min(100, max(0, excitement))
        
        return jsonify({
            "confidence": confidence,
            "nervousness": nervousness,
            "excitement": excitement
        })
        
    except Exception as e:
        print("⚠️ Vision AI Error:", e)
        return jsonify({"confidence": 50, "nervousness": 10, "excitement": 10})

# ─── 2. TEXT AI: Spoken Word Sentiment Analysis ───
@app.route('/analyze_text', methods=['POST'])
def analyze_text():
    data = request.json
    text = data.get('text', '')
    
    if not text:
        return jsonify({'sentiment': 50}) # 50 is neutral
    
    try:
        blob = TextBlob(text)
        polarity = blob.sentiment.polarity
        
        # Convert -1.0 to 1.0 scale into a 0 to 100 score
        sentiment_score = int((polarity + 1.0) * 50)
        
        return jsonify({'sentiment': sentiment_score})
        
    except Exception as e:
        print("⚠️ Text AI Error:", e)
        return jsonify({'sentiment': 50})

if __name__ == '__main__':
    app.run(port=5001, debug=True, threaded=True)