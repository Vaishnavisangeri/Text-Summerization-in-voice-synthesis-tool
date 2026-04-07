/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useRef, useEffect } from 'react';
import { GoogleGenAI, Modality } from "@google/genai";
import { 
  FileText, 
  Volume2, 
  Download, 
  Play, 
  Pause, 
  RotateCcw, 
  Loader2,
  Trash2,
  Settings2
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

export default function App() {
  const [originalText, setOriginalText] = useState('');
  const [summary, setSummary] = useState('');
  const [isSummarizing, setIsSummarizing] = useState(false);
  const [isGeneratingAudio, setIsGeneratingAudio] = useState(false);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [playbackSpeed, setPlaybackSpeed] = useState(1);
  const [summaryLength, setSummaryLength] = useState(50); // Percentage of original
  const audioRef = useRef<HTMLAudioElement>(null);

  const wordCount = (text: string) => text.trim() ? text.trim().split(/\s+/).length : 0;

  const handleSummarize = async () => {
    if (!originalText.trim()) return;
    setIsSummarizing(true);
    try {
      const response = await ai.models.generateContent({
        model: "gemini-3-flash-preview",
        contents: `Summarize the following text to approximately ${summaryLength}% of its original length. Keep it concise and maintain the key points: \n\n${originalText}`,
      });
      setSummary(response.text || '');
      setAudioUrl(null); // Reset audio when summary changes
    } catch (error) {
      console.error("Summarization failed:", error);
    } finally {
      setIsSummarizing(false);
    }
  };

  const handleGenerateAudio = async () => {
    if (!summary.trim()) return;
    setIsGeneratingAudio(true);
    
    // Aggressively clean text for TTS (remove all markdown and special symbols)
    const cleanSummary = summary
      .replace(/\*\*/g, '')
      .replace(/\*/g, '')
      .replace(/#/g, '')
      .replace(/`/g, '')
      .replace(/[^\w\s.,!?;:()"-]/g, ' ') // Keep only alphanumeric and basic punctuation
      .replace(/\s+/g, ' ')
      .trim();

    const maxRetries = 2;
    let attempt = 0;

    const attemptGeneration = async (): Promise<boolean> => {
      try {
        const genAI = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
        const response = await genAI.models.generateContent({
          model: "gemini-2.5-flash-preview-tts",
          contents: [{ parts: [{ text: cleanSummary }] }],
          config: {
            responseModalities: [Modality.AUDIO],
            speechConfig: {
              voiceConfig: {
                // Switching to Zephyr as it might be more stable for certain text types
                prebuiltVoiceConfig: { voiceName: 'Zephyr' },
              },
            },
          },
        });

        const part = response.candidates?.[0]?.content?.parts?.[0];
        const base64Audio = part?.inlineData?.data;
        const mimeType = part?.inlineData?.mimeType;

        if (base64Audio) {
          if (mimeType?.includes('pcm') || !mimeType) {
            const binaryString = atob(base64Audio);
            const len = binaryString.length;
            const bytes = new Uint8Array(len);
            for (let i = 0; i < len; i++) {
              bytes[i] = binaryString.charCodeAt(i);
            }
            const wavHeader = createWavHeader(len, 24000);
            const wavBlob = new Blob([wavHeader, bytes], { type: 'audio/wav' });
            const url = URL.createObjectURL(wavBlob);
            setAudioUrl(url);
          } else {
            const url = `data:${mimeType};base64,${base64Audio}`;
            setAudioUrl(url);
          }
          return true;
        }
        return false;
      } catch (error) {
        console.error(`AI Audio generation attempt ${attempt + 1} failed:`, error);
        return false;
      }
    };

    let success = false;
    while (attempt <= maxRetries) {
      success = await attemptGeneration();
      if (success) break;
      attempt++;
      if (attempt <= maxRetries) {
        await new Promise(resolve => setTimeout(resolve, 2000 * attempt));
      }
    }

    if (!success) {
      console.warn("AI Audio failed after retries. Falling back to browser speech synthesis.");
      handleBrowserFallback();
    }
    
    setIsGeneratingAudio(false);
  };

  const handleBrowserFallback = () => {
    // Stop any existing speech
    window.speechSynthesis.cancel();
    
    const utterance = new SpeechSynthesisUtterance(summary);
    utterance.rate = playbackSpeed;
    
    // We can't easily "download" browser speech, so we just play it
    window.speechSynthesis.speak(utterance);
    
    // Provide a visual hint
    alert("The AI voice service is currently experiencing high load. Using your device's built-in voice instead.");
  };

  // Helper function to create a WAV header for raw PCM data
  const createWavHeader = (dataLength: number, sampleRate: number) => {
    const buffer = new ArrayBuffer(44);
    const view = new DataView(buffer);

    view.setUint32(0, 0x52494646, false); // "RIFF"
    view.setUint32(4, 36 + dataLength, true); // File length
    view.setUint32(8, 0x57415645, false); // "WAVE"
    view.setUint32(12, 0x666d7420, false); // "fmt "
    view.setUint32(16, 16, true); // Chunk size
    view.setUint16(20, 1, true); // Audio format (1 = PCM)
    view.setUint16(22, 1, true); // Number of channels (1 = Mono)
    view.setUint32(24, sampleRate, true); // Sample rate
    view.setUint32(28, sampleRate * 2, true); // Byte rate
    view.setUint16(32, 2, true); // Block align
    view.setUint16(34, 16, true); // Bits per sample
    view.setUint32(36, 0x64617461, false); // "data"
    view.setUint32(40, dataLength, true); // Data length

    return buffer;
  };

  const downloadAudio = () => {
    if (audioUrl) {
      const link = document.createElement('a');
      link.href = audioUrl;
      link.download = 'summary-audio.wav';
      link.click();
    }
  };

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackSpeed;
    }
  }, [playbackSpeed, audioUrl]);

  return (
    <div className="min-h-screen bg-gradient-to-br from-pink-300 via-purple-300 to-pink-400 p-4 md:p-8 font-sans">
      <div className="max-w-6xl mx-auto">
        {/* Header */}
        <header className="text-center mb-12">
          <motion.h1 
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            className="text-4xl md:text-5xl font-bold text-gray-900 mb-4 tracking-tight"
          >
            Text Summarization
          </motion.h1>
          <motion.p 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.2 }}
            className="text-gray-700 text-lg md:text-xl font-medium"
          >
            Effortlessly Condense Texts with Precision and Clarity.
          </motion.p>
        </header>

        {/* Main Content */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          {/* Original Text Panel */}
          <motion.div 
            initial={{ opacity: 0, x: -20 }}
            animate={{ opacity: 1, x: 0 }}
            className="bg-[#e0fcf2] rounded-3xl p-6 shadow-xl border border-white/20 flex flex-col"
          >
            <h2 className="text-2xl font-bold text-gray-800 mb-6 text-center">Original Text</h2>
            
            <div className="relative flex-grow mb-4">
              <textarea
                value={originalText}
                onChange={(e) => setOriginalText(e.target.value)}
                placeholder="Paste your text here..."
                className="w-full h-64 p-4 bg-white rounded-2xl border-none focus:ring-2 focus:ring-emerald-400 resize-none text-gray-800 font-medium shadow-inner"
              />
              {originalText && (
                <button 
                  onClick={() => setOriginalText('')}
                  className="absolute top-2 right-2 p-2 text-gray-400 hover:text-red-500 transition-colors"
                >
                  <Trash2 size={20} />
                </button>
              )}
            </div>

            <div className="flex flex-col items-center gap-4">
              <div className="flex items-center gap-4 w-full px-4">
                <Settings2 size={20} className="text-gray-600" />
                <span className="text-sm font-semibold text-gray-700 whitespace-nowrap">Length: {summaryLength}%</span>
                <input 
                  type="range" 
                  min="10" 
                  max="90" 
                  value={summaryLength} 
                  onChange={(e) => setSummaryLength(parseInt(e.target.value))}
                  className="w-full h-2 bg-emerald-200 rounded-lg appearance-none cursor-pointer accent-emerald-500"
                />
              </div>

              <div className="text-gray-700 font-bold">
                Words: {wordCount(originalText)}
              </div>

              <button
                onClick={handleSummarize}
                disabled={isSummarizing || !originalText.trim()}
                className="bg-[#5c67f2] hover:bg-[#4a54d1] disabled:bg-gray-400 text-white font-bold py-3 px-10 rounded-xl transition-all shadow-lg flex items-center gap-2"
              >
                {isSummarizing ? <Loader2 className="animate-spin" /> : <FileText size={20} />}
                Summarize
              </button>
            </div>
          </motion.div>

          {/* Summary Panel */}
          <motion.div 
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            className="bg-[#f7e0fc] rounded-3xl p-6 shadow-xl border border-white/20 flex flex-col"
          >
            <h2 className="text-2xl font-bold text-gray-800 mb-6 text-center">Summary</h2>
            
            <div className="relative flex-grow mb-4">
              <textarea
                readOnly
                value={summary}
                placeholder="Summary will appear here..."
                className="w-full h-64 p-4 bg-white rounded-2xl border-none text-gray-800 font-medium shadow-inner resize-none"
              />
            </div>

            <div className="flex flex-col items-center gap-6">
              <div className="text-gray-700 font-bold">
                Words: {wordCount(summary)}
              </div>

              <div className="flex flex-col items-center gap-4 w-full">
                <button
                  onClick={handleGenerateAudio}
                  disabled={isGeneratingAudio || !summary.trim()}
                  className="bg-[#5c67f2] hover:bg-[#4a54d1] disabled:bg-gray-400 text-white font-bold py-3 px-10 rounded-xl transition-all shadow-lg flex items-center gap-2"
                >
                  {isGeneratingAudio ? <Loader2 className="animate-spin" /> : <Volume2 size={20} />}
                  Generate Audio
                </button>

                <AnimatePresence>
                  {audioUrl && (
                    <motion.div 
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      className="w-full flex flex-col gap-4 items-center bg-white/50 p-4 rounded-2xl"
                    >
                      <audio 
                        key={audioUrl}
                        ref={audioRef}
                        src={audioUrl} 
                        controls 
                        className="w-full h-10"
                      />
                      
                      <div className="flex flex-wrap items-center justify-center gap-4 w-full">
                        <div className="flex items-center gap-2">
                          <label className="text-sm font-bold text-gray-700">Playback Speed:</label>
                          <select 
                            value={playbackSpeed}
                            onChange={(e) => setPlaybackSpeed(parseFloat(e.target.value))}
                            className="bg-white border border-gray-300 rounded-lg px-2 py-1 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-purple-400"
                          >
                            <option value="0.5">0.5x</option>
                            <option value="0.75">0.75x</option>
                            <option value="1">1x (Normal)</option>
                            <option value="1.25">1.25x</option>
                            <option value="1.5">1.5x</option>
                            <option value="2">2x</option>
                          </select>
                        </div>

                        <button
                          onClick={downloadAudio}
                          className="bg-[#5c67f2] hover:bg-[#4a54d1] text-white font-bold py-2 px-6 rounded-xl transition-all shadow-md flex items-center gap-2 text-sm"
                        >
                          <Download size={16} />
                          Download Audio
                        </button>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          </motion.div>
        </div>

        {/* Footer Info */}
        <footer className="mt-16 text-center text-gray-800/70 max-w-3xl mx-auto">
          <p className="text-sm leading-relaxed">
            In the era of information overload, efficiently extracting key information from vast amounts of text is a critical challenge. 
            This tool leverages advanced AI to provide concise summaries and voice integration for better accessibility.
          </p>
        </footer>
      </div>
    </div>
  );
}
