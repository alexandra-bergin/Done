import { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useTheme, type ThemeName } from '../components/ThemeProvider';
import { 
  ArrowLeft, 
  ArrowRight, 
  Sparkles, 
  Calendar, 
  Cpu, 
  Users, 
  Lock, 
  Play, 
  Pause,
  Volume2,
  VolumeX,
  RefreshCw,
  Palette,
  Terminal,
  Activity,
  Maximize2
} from 'lucide-react';

interface Slide {
  id: number;
  title: string;
  subtitle: string;
  eyebrow: string;
}

export function Slideshow() {
  const { theme, setTheme } = useTheme();
  const [currentSlide, setCurrentSlide] = useState(0);
  const [isThemeMenuOpen, setIsThemeMenuOpen] = useState(false);
  
  // Video Player State
  const [isVideoPlaying, setIsVideoPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [videoProgress, setVideoProgress] = useState(0);
  const videoRef = useRef<HTMLVideoElement>(null);

  // Swarm Diagram State
  const [hoveredAgent, setHoveredAgent] = useState<string | null>(null);

  const slides: Slide[] = [
    {
      id: 0,
      eyebrow: "Google I/O Hackathon · Gemini 3.5 Flash Launch",
      title: "The work of family is real work.",
      subtitle: "done is the open-source infrastructure for managing family complexity.",
    },
    {
      id: 1,
      eyebrow: "01 · The Problem",
      title: "The invisible cost of schedule drift.",
      subtitle: "Families run multiple parallel tracking systems that form silent, expensive contradictions.",
    },
    {
      id: 2,
      eyebrow: "02 · The Brain",
      title: "Powered by Gemini 3.5 Flash.",
      subtitle: "Continuous coordination via the @google/genai SDK, leveraging parallel tool calling.",
    },
    {
      id: 3,
      eyebrow: "03 · The Architecture",
      title: "An always-on subagent swarm.",
      subtitle: "Specialized, single-purpose agents collaborating with Google Calendar as the truth source.",
    },
    {
      id: 4,
      eyebrow: "04 · Interfaces",
      title: "Three interfaces. One household.",
      subtitle: "Meeting parents, kids, and grandparents exactly where they are without new apps.",
    },
    {
      id: 5,
      eyebrow: "05 · Core Principles",
      title: "Local-first, federated when needed.",
      subtitle: "Your family data lives on your family hardware. Cloud is for compute, not memory.",
    },
    {
      id: 6,
      eyebrow: "06 · Video Pitch",
      title: "Watch 'done' in Action",
      subtitle: "1-minute workflow walkthrough demonstrating email intake, chalkboard OCR, and SMS confirmation.",
    }
  ];

  // Keypress listener for navigation
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'ArrowRight' || e.key === 'Space') {
        e.preventDefault();
        setCurrentSlide((prev) => Math.min(prev + 1, slides.length - 1));
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setCurrentSlide((prev) => Math.max(prev - 1, 0));
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [slides.length]);

  // Video Progress Tracker
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const updateProgress = () => {
      if (video.duration) {
        setVideoProgress((video.currentTime / video.duration) * 100);
      }
    };

    video.addEventListener('timeupdate', updateProgress);
    return () => video.removeEventListener('timeupdate', updateProgress);
  }, []);

  const handleVideoToggle = () => {
    const video = videoRef.current;
    if (!video) return;

    if (isVideoPlaying) {
      video.pause();
    } else {
      video.play().catch(err => console.log('Video play failed:', err));
    }
    setIsVideoPlaying(!isVideoPlaying);
  };

  const handleMuteToggle = () => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = !isMuted;
    setIsMuted(!isMuted);
  };

  const handleVideoReset = () => {
    const video = videoRef.current;
    if (!video) return;
    video.currentTime = 0;
    video.play().catch(err => console.log('Video play failed:', err));
    setIsVideoPlaying(true);
  };

  const themes: Array<{ id: ThemeName; label: string; dotClass: string }> = [
    { id: 'done', label: 'Done (Tide Theme)', dotClass: 'bg-primary border-accent' },
    { id: 'slate', label: 'Slate Gray', dotClass: 'bg-[#0F172A]' },
    { id: 'violet', label: 'Violet Indigo', dotClass: 'bg-[#7C3AED]' },
    { id: 'rose', label: 'Rose Pink', dotClass: 'bg-[#E11D48]' },
    { id: 'orange', label: 'Warm Orange', dotClass: 'bg-[#EA580C]' },
    { id: 'dark', label: 'Dark Mode', dotClass: 'bg-foreground border-border' },
  ];

  return (
    <div className="min-h-screen bg-background text-foreground transition-colors duration-500 flex flex-col justify-between p-6 select-none overflow-hidden">
      {/* Top Slide Header */}
      <header className="flex justify-between items-center max-w-7xl mx-auto w-full">
        <div className="flex items-center gap-3">
          <Link to="/brand" className="hover:opacity-90 transition-opacity">
            <img src="/logo.png" alt="done logo" className="h-11 object-contain" />
          </Link>
          <span className="text-xs bg-muted text-muted-foreground font-mono px-2 py-0.5 rounded">
            M0.4 Hackathon Pitch
          </span>
        </div>

        {/* Dynamic Theme Controller Dropdown */}
        <div className="relative">
          <button 
            onClick={() => setIsThemeMenuOpen(!isThemeMenuOpen)}
            className="flex items-center gap-2 border border-border bg-card hover:bg-muted text-foreground text-xs font-semibold px-3 py-1.5 rounded-lg shadow-sm transition-all"
          >
            <Palette className="w-3.5 h-3.5 text-primary" />
            Switch Theme
          </button>
          
          {isThemeMenuOpen && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setIsThemeMenuOpen(false)} />
              <div className="absolute right-0 mt-2 w-48 bg-card border border-border rounded-xl shadow-lg p-1.5 z-50 animate-in fade-in slide-in-from-top-2 duration-200">
                <span className="block text-[10px] font-mono text-muted-foreground px-2 py-1 uppercase tracking-wider">Themes (tweakcn)</span>
                {themes.map((t) => (
                  <button
                    key={t.id}
                    onClick={() => {
                      setTheme(t.id);
                      setIsThemeMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-2 px-2.5 py-1.5 text-left text-xs rounded-md font-semibold transition-colors ${
                      theme === t.id ? 'bg-primary text-primary-foreground' : 'text-foreground hover:bg-muted'
                    }`}
                  >
                    <span className={`w-3 h-3 rounded-full border border-black/10 ${t.dotClass}`} />
                    {t.label}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </header>

      {/* Main Slides Display Wrapper */}
      <main className="max-w-5xl mx-auto w-full flex-1 flex items-center justify-center py-8">
        <div className="w-full relative min-h-[460px] flex items-center">
          
          {/* Slide 0: Title Hook */}
          {currentSlide === 0 && (
            <div className="w-full flex flex-col items-center justify-center text-center gap-6 animate-in fade-in zoom-in-95 duration-500">
              <span className="text-xs bg-primary/10 text-primary border border-primary/20 font-mono font-bold px-3 py-1 rounded-full uppercase tracking-widest">
                {slides[0]?.eyebrow}
              </span>
              <div className="flex flex-col items-center select-none mt-2 max-w-sm w-full">
                <img src="/logo.png" alt="done logo" className="w-full h-auto max-h-56 object-contain rounded" />
              </div>
              <h2 className="font-heading font-extrabold text-3xl md:text-5xl leading-tight max-w-3xl mt-4 text-foreground">
                {slides[0]?.title}
              </h2>
              <p className="text-muted-foreground text-lg md:text-xl max-w-2xl leading-relaxed">
                {slides[0]?.subtitle}
              </p>
            </div>
          )}

          {/* Slide 1: The Drift Problem */}
          {currentSlide === 1 && (
            <div className="w-full grid grid-cols-1 md:grid-cols-2 gap-8 items-center animate-in fade-in duration-500">
              <div className="flex flex-col gap-4">
                <span className="text-xs text-primary font-mono font-bold uppercase tracking-wider">{slides[1]?.eyebrow}</span>
                <h2 className="font-heading font-black text-3xl md:text-4xl leading-tight text-foreground">{slides[1]?.title}</h2>
                <p className="text-muted-foreground text-base md:text-lg leading-relaxed">{slides[1]?.subtitle}</p>
                <div className="bg-primary/5 border border-primary/15 rounded-xl p-4 flex gap-3 text-xs leading-relaxed text-muted-foreground mt-2">
                  <span className="font-bold text-primary block mt-0.5">Note:</span>
                  <span>done reconciles back to Google Calendar. It preserves the systems families already use (chalkboards, text threads) and aligns them seamlessly.</span>
                </div>
              </div>
              
              <div className="grid grid-cols-2 gap-3">
                <div className="border border-border bg-card p-4 rounded-xl shadow-sm flex flex-col gap-1">
                  <span className="text-[10px] font-mono text-muted-foreground uppercase tracking-widest">Google Calendar</span>
                  <span className="font-semibold text-sm text-foreground">Soccer 4:30pm</span>
                  <span className="text-xs text-muted-foreground italic mt-2">Sunday edit</span>
                </div>
                <div className="border border-border bg-card p-4 rounded-xl shadow-sm flex flex-col gap-1">
                  <span className="text-[10px] font-mono text-primary uppercase tracking-widest">Chalkboard Photo</span>
                  <span className="font-semibold text-sm text-foreground">Soccer 5:00pm</span>
                  <span className="text-xs text-muted-foreground italic mt-2">Written Monday</span>
                </div>
                <div className="border border-border bg-card p-4 rounded-xl shadow-sm flex flex-col gap-1">
                  <span className="text-[10px] font-mono text-secondary uppercase tracking-widest">TeamSnap Email</span>
                  <span className="font-semibold text-sm text-foreground">Moved to 5:30pm</span>
                  <span className="text-xs text-muted-foreground italic mt-2">Unread newsletter</span>
                </div>
                <div className="border-2 border-destructive bg-destructive/5 p-4 rounded-xl shadow-sm flex flex-col gap-1">
                  <span className="text-[10px] font-mono text-destructive uppercase tracking-widest">Group Text</span>
                  <span className="font-semibold text-sm text-foreground">"Are we playing?"</span>
                  <span className="text-xs text-destructive/80 italic mt-2">Tuesday drift</span>
                </div>
              </div>
            </div>
          )}

          {/* Slide 2: Gemini Flash Tech */}
          {currentSlide === 2 && (
            <div className="w-full grid grid-cols-1 md:grid-cols-2 gap-8 items-center animate-in fade-in duration-500">
              <div className="flex flex-col gap-4">
                <span className="text-xs text-primary font-mono font-bold uppercase tracking-wider">{slides[2]?.eyebrow}</span>
                <h2 className="font-heading font-black text-3xl md:text-4xl leading-tight text-foreground">{slides[2]?.title}</h2>
                <p className="text-muted-foreground text-base md:text-lg leading-relaxed">{slides[2]?.subtitle}</p>
                
                <ul className="flex flex-col gap-2.5 mt-2">
                  <li className="flex items-start gap-2 text-sm">
                    <span className="w-1.5 h-1.5 rounded-full bg-primary mt-2 flex-shrink-0" />
                    <span><strong>15-Minute Sync</strong>: Auto-reconciliation of calendar states on cron.</span>
                  </li>
                  <li className="flex items-start gap-2 text-sm">
                    <span className="w-1.5 h-1.5 rounded-full bg-primary mt-2 flex-shrink-0" />
                    <span><strong>Parallel Functions</strong>: Parallel tool calls allow Flash to pull weather, search calendar, and evaluate conflicts in a single turn.</span>
                  </li>
                  <li className="flex items-start gap-2 text-sm">
                    <span className="w-1.5 h-1.5 rounded-full bg-primary mt-2 flex-shrink-0" />
                    <span><strong>Multimodal OCR</strong>: Evaluates handwritten chalkboard calendar photos to detect modifications.</span>
                  </li>
                </ul>
              </div>

              <div className="bg-card border border-border rounded-2xl p-6 shadow-md flex flex-col gap-4 font-mono text-xs text-muted-foreground">
                <div className="flex items-center gap-2 border-b border-border pb-3">
                  <Terminal className="w-4 h-4 text-primary" />
                  <span className="font-bold text-foreground">Gemini Tool Invocation</span>
                </div>
                <div className="flex flex-col gap-2">
                  <span className="text-primary font-bold">@google/genai SDK // parallel execution</span>
                  <div className="bg-muted/40 p-2.5 rounded border border-border">
                    <span className="text-foreground">ai.models.generateContent({'{'}</span>
                    <span className="block pl-4">model: 'gemini-2.5-flash',</span>
                    <span className="block pl-4">contents: 'Simulate chalkboard delta import',</span>
                    <span className="block pl-4">tools: [chalkboardOCR, syncCalendar, checkConflicts]</span>
                    <span className="text-foreground">{'}'})</span>
                  </div>
                  <div className="flex items-center gap-2 text-green-600 mt-1">
                    <Activity className="w-3.5 h-3.5 animate-pulse" />
                    <span>Parallel tool output received in 820ms</span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Slide 3: Swarm Architecture */}
          {currentSlide === 3 && (
            <div className="w-full flex flex-col gap-6 animate-in fade-in duration-500">
              <div className="text-center max-w-2xl mx-auto flex flex-col gap-2">
                <span className="text-xs text-primary font-mono font-bold uppercase tracking-wider">{slides[3]?.eyebrow}</span>
                <h2 className="font-heading font-black text-3xl tracking-tight text-foreground">{slides[3]?.title}</h2>
                <p className="text-muted-foreground text-sm leading-normal">{slides[3]?.subtitle}</p>
              </div>

              {/* Swarm Visualizer Grid */}
              <div className="grid grid-cols-1 md:grid-cols-5 gap-4 items-stretch mt-4">
                
                {/* Orchestrator Center Card */}
                <div className="md:col-span-2 border-2 border-primary bg-primary/5 rounded-2xl p-6 flex flex-col justify-between shadow-sm relative">
                  <div>
                    <span className="text-[10px] font-mono text-primary font-bold uppercase tracking-widest block mb-1">Central Brain</span>
                    <h3 className="font-heading font-black text-xl text-foreground">Orchestrator Agent</h3>
                    <p className="text-xs text-muted-foreground mt-2 leading-relaxed">
                      Coordinates SMS and web queries, invokes parallel models, reads context memory, and coordinates specialists.
                    </p>
                  </div>
                  <div className="border border-primary/20 bg-primary/10 rounded-lg p-2.5 text-[10px] font-mono text-primary mt-4 flex items-center justify-between">
                    <span>STATUS: LISTENING</span>
                    <span className="w-2.5 h-2.5 rounded-full bg-primary animate-ping" />
                  </div>
                </div>

                {/* Specialists Stack */}
                <div className="md:col-span-3 grid grid-cols-2 gap-3">
                  {[
                    { id: 'ocr', title: 'Chalkboard OCR', desc: 'Converts handwriting photo templates to calendar events.' },
                    { id: 'triage', title: 'Email Triage', desc: 'Scans inbox files to sort out actionable invitations.' },
                    { id: 'conflict', title: 'Conflict Detector', desc: 'Identifies schedule double-bookings per family member.' },
                    { id: 'memory', title: 'Memory Bank', desc: 'Persists context facts ("Owen has allergy") across runs.' },
                  ].map((agent) => {
                    const isHovered = hoveredAgent === agent.id;
                    return (
                      <div
                        key={agent.id}
                        onMouseEnter={() => setHoveredAgent(agent.id)}
                        onMouseLeave={() => setHoveredAgent(null)}
                        className={`border rounded-xl p-4 flex flex-col justify-between transition-all duration-200 cursor-pointer shadow-sm ${
                          isHovered 
                            ? 'border-secondary bg-secondary/5 ring-1 ring-secondary' 
                            : 'border-border bg-card hover:border-muted-foreground'
                        }`}
                      >
                        <div>
                          <h4 className="font-bold text-sm text-foreground">{agent.title}</h4>
                          <p className="text-[11px] text-muted-foreground mt-1 leading-normal">{agent.desc}</p>
                        </div>
                        <span className="text-[9px] font-mono text-muted-foreground mt-3 uppercase tracking-widest block text-right">
                          {isHovered ? 'Active Target' : 'Hover to inspect'}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Hover Detail Panel */}
              <div className="border border-border bg-card rounded-xl p-3 min-h-[58px] flex items-center text-xs text-muted-foreground">
                {hoveredAgent === 'ocr' && (
                  <span><strong>Chalkboard OCR Subagent:</strong> Utilizes Gemini multimodal capability. Accepts image streams → yields JSON matrix of dates, items, and tasks. Requires parent confirmation before writing changes.</span>
                )}
                {hoveredAgent === 'triage' && (
                  <span><strong>Email Triage Subagent:</strong> Performs semantic classification of Gmail inbox messages. Filters out school newsletters and logs EVites and SignupGenius threads as actionable items.</span>
                )}
                {hoveredAgent === 'conflict' && (
                  <span><strong>Conflict Detector:</strong> Employs interval SQL checks combined with LLM soft-triage. Raises flags if kids have overlapping soccer games or transport times are under 10 minutes.</span>
                )}
                {hoveredAgent === 'memory' && (
                  <span><strong>Memory Bank:</strong> The long-term database for household habits. Learns context values conversationally so the parent does not have to define manual routing matrices.</span>
                )}
                {!hoveredAgent && (
                  <span className="italic mx-auto">Hover over any specialist agent to inspect their custom prompt focus and tool interface.</span>
                )}
              </div>
            </div>
          )}

          {/* Slide 4: Interfaces */}
          {currentSlide === 4 && (
            <div className="w-full flex flex-col gap-6 animate-in fade-in duration-500">
              <div className="text-center max-w-xl mx-auto flex flex-col gap-2">
                <span className="text-xs text-primary font-mono font-bold uppercase tracking-wider">{slides[4]?.eyebrow}</span>
                <h2 className="font-heading font-black text-3xl tracking-tight text-foreground">{slides[4]?.title}</h2>
                <p className="text-muted-foreground text-sm leading-normal">{slides[4]?.subtitle}</p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-2">
                <div className="border border-border bg-card rounded-xl p-5 flex flex-col gap-3 shadow-sm">
                  <div className="w-8 h-8 rounded-lg bg-pink-100 dark:bg-pink-900/30 text-pink-600 dark:text-pink-400 flex items-center justify-center font-bold text-sm">
                    K
                  </div>
                  <h3 className="font-bold text-base text-foreground">Kids (SMS / Voice)</h3>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Zero login. A nine-year-old texts a phone number: "what is tomorrow?" and receives a plain-English layout showing sports times, rides, and outfits.
                  </p>
                </div>

                <div className="border-2 border-primary bg-primary/5 rounded-xl p-5 flex flex-col gap-3 shadow-sm">
                  <div className="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
                    <Users className="w-4 h-4" />
                  </div>
                  <h3 className="font-bold text-base text-foreground">Parents (Console)</h3>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    The parent cockpit dashboard. Manages settings allowlists, reads weekly conflict diagnostics, and approves inbox RSVP action cards in one click.
                  </p>
                </div>

                <div className="border border-border bg-card rounded-xl p-5 flex flex-col gap-3 shadow-sm">
                  <div className="w-8 h-8 rounded-lg bg-blue-100 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 flex items-center justify-center">
                    <Calendar className="w-4 h-4" />
                  </div>
                  <h3 className="font-bold text-base text-foreground">Grandparents (Read-Only)</h3>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    A large-type weekly dashboard view. Sent as an SMS link on Sunday morning, requiring zero passwords, logins, or app store downloads.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Slide 5: Open Source & Security */}
          {currentSlide === 5 && (
            <div className="w-full grid grid-cols-1 md:grid-cols-2 gap-8 items-center animate-in fade-in duration-500">
              <div className="flex flex-col gap-4">
                <span className="text-xs text-primary font-mono font-bold uppercase tracking-wider">{slides[5]?.eyebrow}</span>
                <h2 className="font-heading font-black text-3xl md:text-4xl leading-tight text-foreground">{slides[5]?.title}</h2>
                <p className="text-muted-foreground text-base md:text-lg leading-relaxed">{slides[5]?.subtitle}</p>
                
                <div className="flex items-center gap-3 border border-border bg-card p-4 rounded-xl mt-2 shadow-sm">
                  <Lock className="w-6 h-6 text-primary flex-shrink-0" />
                  <div>
                    <span className="font-bold text-sm block">100% Data Sovereignty</span>
                    <span className="text-xs text-muted-foreground leading-normal block">Your family database stays locally in a single-file SQLite container. Cloud is utilized solely as ephemeral token parse steps.</span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3">
                <div className="border border-border bg-card rounded-xl p-5 shadow-sm">
                  <span className="font-bold text-sm text-foreground block">MIT / AGPL Self-Hosted Stack</span>
                  <p className="text-xs text-muted-foreground mt-2 leading-relaxed">
                    Designed to run on a Raspberry Pi, a Mac mini in a closet, or a $5/month VPS. Spin up the entire multi-container service in one line:
                  </p>
                  <code className="block bg-muted/60 p-2 rounded font-mono text-[10px] mt-3 border border-border">
                    $ docker compose up -d
                  </code>
                </div>

                <div className="border border-border bg-card rounded-xl p-5 shadow-sm">
                  <span className="font-bold text-sm text-foreground block">Bring Your Own API Key</span>
                  <p className="text-xs text-muted-foreground mt-2 leading-relaxed">
                    No corporate subscriptions or data brokers. Add your own Google Gemini API key to run a customized household orchestrator free of SaaS lock-in.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Slide 6: Demo Video Slide */}
          {currentSlide === 6 && (
            <div className="w-full flex flex-col gap-6 items-center justify-center animate-in fade-in duration-500">
              <div className="text-center max-w-xl mx-auto flex flex-col gap-2">
                <span className="text-xs text-primary font-mono font-bold uppercase tracking-wider">{slides[6]?.eyebrow}</span>
                <h2 className="font-heading font-black text-3xl tracking-tight text-foreground">{slides[6]?.title}</h2>
                <p className="text-muted-foreground text-sm leading-normal">{slides[6]?.subtitle}</p>
              </div>

              {/* Interactive Video Player Shell */}
              <div className="relative max-w-2xl w-full aspect-video bg-black rounded-2xl overflow-hidden shadow-2xl border border-border group">
                {/* Fallback mock visual if video is not loaded or missing */}
                <video 
                  ref={videoRef}
                  src="/assets/demo.mp4" 
                  className="w-full h-full object-cover"
                  playsInline
                  onClick={handleVideoToggle}
                />

                {/* Simulated / Fallback visual poster when video hasn't played */}
                {(!isVideoPlaying && (!videoRef.current || videoRef.current.currentTime === 0)) && (
                  <div className="absolute inset-0 bg-gradient-to-tr from-[#FF5A00]/90 to-[#0066CC]/80 flex flex-col items-center justify-center p-8 gap-4 select-none">
                    <div className="w-16 h-16 rounded-full bg-white/20 backdrop-blur-md flex items-center justify-center hover:scale-105 active:scale-95 transition-all cursor-pointer border border-white/30" onClick={handleVideoToggle}>
                      <Play className="w-7 h-7 text-white fill-current ml-1" />
                    </div>
                    <div className="text-center text-white">
                      <h4 className="font-heading font-extrabold text-lg tracking-wide flex items-center justify-center gap-2">
                        done: Product Pitch <span className="text-xs bg-white/10 px-2 py-0.5 rounded uppercase font-semibold">1:00 min</span>
                      </h4>
                      <p className="text-xs text-white/80 mt-1 max-w-sm">
                        Witness the automated chalkboard scanning and conflict detection engine in real-time.
                      </p>
                    </div>
                  </div>
                )}

                {/* Glassmorphic Playback Control Bar */}
                <div className="absolute bottom-0 left-0 right-0 bg-black/40 backdrop-blur-md border-t border-white/10 px-4 py-3 flex items-center justify-between gap-4 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity duration-200">
                  <div className="flex items-center gap-2">
                    <button 
                      onClick={handleVideoToggle}
                      className="text-white hover:text-primary transition-colors p-1"
                    >
                      {isVideoPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current" />}
                    </button>
                    <button 
                      onClick={handleVideoReset}
                      className="text-white hover:text-primary transition-colors p-1"
                      title="Replay"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Progress Bar Container */}
                  <div className="flex-1 h-1.5 bg-white/20 rounded-full overflow-hidden cursor-pointer relative">
                    <div 
                      className="absolute top-0 bottom-0 left-0 bg-primary rounded-full transition-all duration-100"
                      style={{ width: `${videoProgress}%` }}
                    />
                  </div>

                  <div className="flex items-center gap-3">
                    <button 
                      onClick={handleMuteToggle}
                      className="text-white hover:text-primary transition-colors p-1"
                    >
                      {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                    </button>
                    <span className="text-[10px] text-white/80 font-mono">
                      {videoRef.current ? Math.floor(videoRef.current.currentTime) : 0}s / 60s
                    </span>
                    <Maximize2 className="w-3.5 h-3.5 text-white hover:text-primary cursor-pointer transition-colors" />
                  </div>
                </div>
              </div>
            </div>
          )}

        </div>
      </main>

      {/* Bottom Navigation and Progress Controls */}
      <footer className="max-w-7xl mx-auto w-full flex items-center justify-between border-t border-border pt-6 transition-colors">
        <div className="flex gap-1.5">
          {slides.map((_, idx) => (
            <button
              key={idx}
              onClick={() => setCurrentSlide(idx)}
              className={`h-2 rounded-full transition-all ${
                idx === currentSlide ? 'w-8 bg-primary' : 'w-2 bg-muted hover:bg-muted-foreground/60'
              }`}
              aria-label={`Go to slide ${idx + 1}`}
            />
          ))}
        </div>

        <div className="flex items-center gap-4">
          <span className="text-xs text-muted-foreground font-semibold">
            Slide {currentSlide + 1} of {slides.length}
          </span>
          
          <div className="flex items-center gap-2">
            <button
              onClick={() => setCurrentSlide((prev) => Math.max(prev - 1, 0))}
              disabled={currentSlide === 0}
              className="border border-border bg-card hover:bg-muted text-foreground p-2 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              aria-label="Previous Slide"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            
            <button
              onClick={() => setCurrentSlide((prev) => Math.min(prev + 1, slides.length - 1))}
              disabled={currentSlide === slides.length - 1}
              className="bg-primary text-primary-foreground hover:bg-primary/95 p-2 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed transition-colors shadow"
              aria-label="Next Slide"
            >
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
