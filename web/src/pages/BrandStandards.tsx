import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTheme, type ThemeName } from '../components/ThemeProvider';
import { 
  Clipboard, 
  Check, 
  Palette, 
  Type, 
  Layout, 
  Sparkles, 
  ArrowLeft, 
  Play, 
  Info,
  Calendar,
  Layers
} from 'lucide-react';

interface ColorSwatch {
  name: string;
  variable: string;
  hex: string;
  hsl: string;
  description: string;
}

export function BrandStandards() {
  const { theme, setTheme } = useTheme();
  const [copiedText, setCopiedText] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'buttons' | 'cards' | 'forms' | 'dialogs'>('buttons');
  const [showModal, setShowModal] = useState(false);

  const copyToClipboard = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    setCopiedText(label);
    setTimeout(() => setCopiedText(null), 1500);
  };

  // Swatches for the "Done" Tide-inspired theme specifically
  const doneSwatches: ColorSwatch[] = [
    { name: 'Tide Orange (Primary)', variable: '--primary', hex: '#FF5A00', hsl: '22 100% 50%', description: 'Action triggers, buttons, and brand focus highlights.' },
    { name: 'Tide Blue (Secondary)', variable: '--secondary', hex: '#0066CC', hsl: '210 100% 40%', description: 'Calendar source of truth mapping, links, and system elements.' },
    { name: 'Tide Yellow (Accent)', variable: '--accent', hex: '#FCD116', hsl: '48 100% 50%', description: 'Interactive states, warnings, and highlighting.' },
    { name: 'Warm Cream (Background)', variable: '--background', hex: '#FEFCE8', hsl: '48 100% 96%', description: 'Primary page backgrounds for high readability.' },
    { name: 'Deep Navy (Foreground)', variable: '--foreground', hex: '#0B1020', hsl: '224 71.4% 4.1%', description: 'Primary headings and high-contrast body text.' },
    { name: 'Cream Card (Card)', variable: '--card', hex: '#FFFDF0', hsl: '48 100% 98%', description: 'Containers, panels, and dashboard widgets.' }
  ];

  const themes: Array<{ id: ThemeName; label: string; primaryColor: string; bgColor: string }> = [
    { id: 'done', label: 'Done (Tide)', primaryColor: '#FF5A00', bgColor: '#FEFCE8' },
    { id: 'slate', label: 'Slate', primaryColor: '#0F172A', bgColor: '#FFFFFF' },
    { id: 'violet', label: 'Violet', primaryColor: '#7C3AED', bgColor: '#F9F8FD' },
    { id: 'rose', label: 'Rose', primaryColor: '#E11D48', bgColor: '#FFF1F2' },
    { id: 'orange', label: 'Orange', primaryColor: '#EA580C', bgColor: '#FFF7ED' },
    { id: 'dark', label: 'Dark Mode', primaryColor: '#FF5A00', bgColor: '#0F172A' },
  ];

  return (
    <div className="min-height-screen bg-background text-foreground transition-colors duration-300 pb-20">
      {/* Top Banner Navigation */}
      <header className="border-b border-border bg-card/50 backdrop-blur-md sticky top-0 z-40 transition-colors">
        <div className="max-w-6xl mx-auto px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link to="/" className="text-muted-foreground hover:text-primary transition-colors">
              <ArrowLeft className="w-5 h-5" />
            </Link>
            <div className="h-6 w-px bg-border"></div>
            <img src="/logo.png" alt="done logo" className="h-11 object-contain" />
            <span className="text-xs bg-secondary/10 text-secondary border border-secondary/20 rounded-full px-2.5 py-0.5 font-semibold uppercase tracking-wider">
              Brand Hub
            </span>
          </div>

          <div className="flex items-center gap-3">
            <Link 
              to="/slideshow" 
              className="flex items-center gap-2 bg-primary text-primary-foreground hover:bg-primary/90 font-semibold px-4 py-2 rounded-lg transition-colors text-sm shadow-md"
            >
              <Play className="w-4 h-4 fill-current" />
              View Slideshow
            </Link>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-6 pt-12 flex flex-col gap-16">
        {/* Intro Hero Section */}
        <section className="flex flex-col md:flex-row gap-8 items-start md:items-center justify-between bg-card border border-border rounded-2xl p-8 shadow-sm transition-colors">
          <div className="flex flex-col gap-3 max-w-2xl">
            <div className="flex items-center gap-2 text-primary font-semibold text-sm tracking-wider uppercase">
              <Sparkles className="w-4 h-4" /> Design System Specifications
            </div>
            <h1 className="font-heading font-black text-4xl md:text-5xl tracking-tight leading-none text-foreground">
              Domestic Utility, Elevated.
            </h1>
            <p className="text-muted-foreground text-lg leading-relaxed">
              The visual language of <strong>done</strong> draws inspiration from household laundry detergent branding—clean, high-energy, and retro-modern. It treats the complexity of family logistics as a chore to be swept clean.
            </p>
          </div>

          {/* Logo Showcase Widget */}
          <div className="border-4 border-primary rounded-xl p-4 shadow-md bg-card w-full md:w-80 flex items-center justify-center">
            <img src="/logo.png" alt="done logo" className="w-full h-auto max-h-40 object-contain rounded" />
          </div>
        </section>

        {/* Theme Selector Section */}
        <section className="flex flex-col gap-6">
          <div className="flex items-center gap-2">
            <Palette className="w-5 h-5 text-primary" />
            <h2 className="font-heading font-extrabold text-2xl tracking-tight">Central Theme Controller</h2>
          </div>
          <p className="text-muted-foreground -mt-3">
            Change the global theme selection using the buttons below. These variables affect both this design library and the hackathon presentation slideshow.
          </p>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {themes.map((t) => {
              const isActive = theme === t.id;
              return (
                <button
                  key={t.id}
                  onClick={() => setTheme(t.id)}
                  className={`flex flex-col items-start gap-4 p-4 rounded-xl border text-left transition-all duration-200 shadow-sm ${
                    isActive 
                      ? 'border-primary ring-2 ring-primary bg-card' 
                      : 'border-border hover:border-muted-foreground bg-card/60'
                  }`}
                >
                  <div className="flex gap-1.5">
                    <span 
                      className="w-5 h-5 rounded-full border border-black/10 flex-shrink-0 shadow-inner"
                      style={{ backgroundColor: t.primaryColor }}
                    />
                    <span 
                      className="w-5 h-5 rounded-full border border-black/10 flex-shrink-0 shadow-inner -ml-2"
                      style={{ backgroundColor: t.bgColor }}
                    />
                  </div>
                  <div>
                    <span className="font-semibold block text-sm leading-tight">{t.label}</span>
                    <span className="text-xs text-muted-foreground block mt-0.5">
                      {isActive ? 'Active Theme' : 'Select'}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Theme Values & Swatches Grid */}
        <section className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          <div className="lg:col-span-2 flex flex-col gap-6">
            <div className="flex items-center gap-2">
              <Layers className="w-5 h-5 text-primary" />
              <h2 className="font-heading font-extrabold text-2xl tracking-tight">Active Color Palette</h2>
            </div>
            
            {theme === 'done' ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {doneSwatches.map((swatch) => (
                  <div 
                    key={swatch.name}
                    className="border border-border bg-card rounded-xl p-4 flex gap-4 shadow-sm transition-all"
                  >
                    <div 
                      className="w-16 h-16 rounded-lg border border-black/10 shadow-inner flex-shrink-0"
                      style={{ backgroundColor: swatch.hex }}
                    />
                    <div className="flex flex-col justify-between flex-1 min-w-0">
                      <div>
                        <span className="font-bold text-sm block leading-tight text-foreground truncate">{swatch.name}</span>
                        <span className="text-xs text-muted-foreground mt-0.5 block leading-normal">{swatch.description}</span>
                      </div>
                      <div className="flex items-center gap-2 mt-2">
                        <button
                          onClick={() => copyToClipboard(swatch.hex, swatch.hex)}
                          className="text-[10px] bg-muted hover:bg-muted/80 text-muted-foreground hover:text-foreground font-mono px-2 py-0.5 rounded flex items-center gap-1 transition-colors"
                        >
                          {copiedText === swatch.hex ? <Check className="w-3 h-3 text-green-600" /> : <Clipboard className="w-3 h-3" />}
                          {swatch.hex}
                        </button>
                        <button
                          onClick={() => copyToClipboard(swatch.hsl, swatch.hsl)}
                          className="text-[10px] bg-muted hover:bg-muted/80 text-muted-foreground hover:text-foreground font-mono px-2 py-0.5 rounded flex items-center gap-1 transition-colors"
                        >
                          {copiedText === swatch.hsl ? <Check className="w-3 h-3 text-green-600" /> : <Clipboard className="w-3 h-3" />}
                          HSL
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="border border-border bg-card/50 rounded-xl p-6 flex flex-col items-center justify-center text-center gap-3">
                <Info className="w-8 h-8 text-muted-foreground" />
                <div>
                  <h3 className="font-bold text-base">Standard Shadcn Theme active</h3>
                  <p className="text-sm text-muted-foreground max-w-sm mt-1">
                    You have toggled to a standard theme selector. Check the component preview to see how variables map dynamically to standard colors.
                  </p>
                </div>
                <button 
                  onClick={() => setTheme('done')}
                  className="bg-primary text-primary-foreground font-semibold px-4 py-2 rounded-lg text-sm transition-colors mt-2"
                >
                  Restore custom 'Done' Theme
                </button>
              </div>
            )}
          </div>

          {/* Typography Previews */}
          <div className="flex flex-col gap-6">
            <div className="flex items-center gap-2">
              <Type className="w-5 h-5 text-primary" />
              <h2 className="font-heading font-extrabold text-2xl tracking-tight">Typography Scale</h2>
            </div>
            
            <div className="border border-border bg-card rounded-xl p-6 flex flex-col gap-6 shadow-sm">
              <div className="flex flex-col gap-1 border-b border-border pb-4">
                <span className="text-[10px] font-mono text-muted-foreground uppercase tracking-widest">Heading (Outfit)</span>
                <span className="font-heading font-black text-4xl tracking-tight leading-none text-foreground">Black 4xl</span>
                <span className="font-heading font-extrabold text-2xl tracking-tight mt-2 text-foreground">Extrabold 2xl</span>
                <span className="font-heading font-bold text-lg tracking-tight mt-1 text-foreground">Bold lg</span>
              </div>

              <div className="flex flex-col gap-2">
                <span className="text-[10px] font-mono text-muted-foreground uppercase tracking-widest">Body & UI (Inter)</span>
                <p className="text-base text-foreground leading-relaxed">
                  Regular Base. A swarm of small specialized agents reconciles family chalkboards into a single source of truth.
                </p>
                <p className="text-sm text-muted-foreground">
                  Small Muted. Writes to the world always pass through confirmation.
                </p>
                <p className="text-xs font-mono bg-muted text-muted-foreground p-2 rounded">
                  Mono: W01 - Google Calendar sync
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Component Showcase Library */}
        <section className="flex flex-col gap-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Layout className="w-5 h-5 text-primary" />
              <h2 className="font-heading font-extrabold text-2xl tracking-tight">Shadcn Component Library</h2>
            </div>

            <div className="flex border border-border bg-card rounded-lg p-0.5 overflow-hidden">
              {(['buttons', 'cards', 'forms', 'dialogs'] as const).map((tab) => (
                <button
                  key={tab}
                  onClick={() => setActiveTab(tab)}
                  className={`text-xs px-3 py-1.5 rounded-md font-semibold transition-all capitalize ${
                    activeTab === tab 
                      ? 'bg-primary text-primary-foreground shadow-sm' 
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>
          </div>

          <div className="border border-border bg-card rounded-2xl p-8 min-h-80 flex items-center justify-center shadow-sm">
            {activeTab === 'buttons' && (
              <div className="flex flex-wrap gap-4 items-center justify-center">
                <button className="bg-primary text-primary-foreground font-semibold px-4 py-2 rounded-lg text-sm shadow hover:bg-primary/95 transition-colors">
                  Primary Button
                </button>
                <button className="bg-secondary text-secondary-foreground font-semibold px-4 py-2 rounded-lg text-sm shadow hover:bg-secondary/95 transition-colors">
                  Secondary Button
                </button>
                <button className="bg-background border border-border text-foreground hover:bg-muted font-semibold px-4 py-2 rounded-lg text-sm transition-colors">
                  Outline Button
                </button>
                <button className="bg-destructive text-destructive-foreground font-semibold px-4 py-2 rounded-lg text-sm shadow hover:bg-destructive/95 transition-colors">
                  Destructive Button
                </button>
                <button className="text-muted-foreground hover:text-foreground hover:bg-muted font-semibold px-4 py-2 rounded-lg text-sm transition-all">
                  Ghost Button
                </button>
                <button className="bg-primary/50 text-primary-foreground/50 font-semibold px-4 py-2 rounded-lg text-sm cursor-not-allowed" disabled>
                  Disabled Button
                </button>
              </div>
            )}

            {activeTab === 'cards' && (
              <div className="max-w-md w-full border border-border bg-card rounded-xl overflow-hidden shadow-md">
                <div className="p-6 border-b border-border bg-muted/20">
                  <div className="flex items-center gap-2 text-primary font-bold text-xs uppercase tracking-wider">
                    <Calendar className="w-4 h-4" /> Tomorrow's Agenda
                  </div>
                  <h3 className="font-heading font-extrabold text-xl mt-1 text-foreground">Family Chore Day</h3>
                  <p className="text-xs text-muted-foreground mt-0.5">Sunday sync cycle - Weekly event</p>
                </div>
                <div className="p-6 flex flex-col gap-4">
                  <p className="text-sm text-foreground leading-relaxed">
                    Our chalkboard parser OCR will scan the fridge notes and sync the events. 3 items have conflict issues that require direct action.
                  </p>
                  <div className="bg-muted/30 border border-border rounded-lg p-3 flex items-center justify-between">
                    <div>
                      <span className="font-bold text-xs block text-foreground">RSVP Pending</span>
                      <span className="text-[11px] text-muted-foreground mt-0.5 block">Taylor's birthday party invites</span>
                    </div>
                    <span className="text-xs bg-primary text-primary-foreground font-semibold rounded-full px-2.5 py-0.5">
                      Confirm
                    </span>
                  </div>
                </div>
                <div className="p-4 bg-muted/10 border-t border-border flex justify-end gap-2">
                  <button className="bg-background border border-border hover:bg-muted text-foreground font-semibold px-3 py-1.5 rounded-lg text-xs transition-colors">
                    Snooze
                  </button>
                  <button className="bg-primary text-primary-foreground font-semibold px-3 py-1.5 rounded-lg text-xs hover:bg-primary/95 transition-colors">
                    Approve Sync
                  </button>
                </div>
              </div>
            )}

            {activeTab === 'forms' && (
              <form className="max-w-sm w-full flex flex-col gap-4" onSubmit={(e) => e.preventDefault()}>
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-semibold text-muted-foreground" htmlFor="email-demo">Email Address</label>
                  <input 
                    type="email" 
                    id="email-demo"
                    placeholder="parent@done.family"
                    className="w-full bg-background text-foreground border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-semibold text-muted-foreground" htmlFor="role-demo">Household Role</label>
                  <select 
                    id="role-demo"
                    className="w-full bg-background text-foreground border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all"
                  >
                    <option>Parent (Full admin console)</option>
                    <option>Grandparent (Read-only week view)</option>
                    <option>Kid (SMS query allowlist)</option>
                  </select>
                </div>
                <button type="submit" className="bg-primary text-primary-foreground font-semibold py-2 rounded-lg text-sm shadow hover:bg-primary/95 transition-colors mt-2">
                  Save Member Profile
                </button>
              </form>
            )}

            {activeTab === 'dialogs' && (
              <div className="flex flex-col items-center justify-center gap-4 text-center">
                <Info className="w-12 h-12 text-primary" />
                <div>
                  <h3 className="font-heading font-extrabold text-lg">Simulated Overlay Modals</h3>
                  <p className="text-sm text-muted-foreground max-w-xs mt-1">
                    Tweakcn and shadcn enforce zero inline styles on overlay layers. Click the button below to render a standard interactive modal.
                  </p>
                </div>
                <button 
                  onClick={() => setShowModal(true)}
                  className="bg-primary text-primary-foreground font-semibold px-4 py-2 rounded-lg text-sm shadow hover:bg-primary/95 transition-colors"
                >
                  Trigger Modal
                </button>
              </div>
            )}
          </div>
        </section>
      </main>

      {/* Interactive Modal Backdrop */}
      {showModal && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-card border border-border max-w-sm w-full rounded-2xl p-6 shadow-xl flex flex-col gap-4 animate-in fade-in zoom-in-95 duration-200">
            <div>
              <h3 className="font-heading font-extrabold text-xl text-foreground">Action Confirmation</h3>
              <p className="text-sm text-muted-foreground mt-1">
                RSVP YES for Eva to Taylor's Birthday Party? This writes directly to Google Calendar.
              </p>
            </div>
            
            <div className="bg-primary/10 border border-primary/20 text-primary p-3 rounded-lg flex gap-2.5 items-start">
              <Info className="w-5 h-5 flex-shrink-0 mt-0.5" />
              <div className="text-xs leading-normal">
                <strong>requires_confirmation: true</strong> - This write triggers a standard 5-minute TTL entry in our notifications repository.
              </div>
            </div>

            <div className="flex justify-end gap-2 mt-2">
              <button 
                onClick={() => setShowModal(false)}
                className="bg-background border border-border hover:bg-muted text-foreground px-4 py-2 rounded-lg text-sm transition-colors font-semibold"
              >
                No, cancel
              </button>
              <button 
                onClick={() => {
                  alert('Confirmed!');
                  setShowModal(false);
                }}
                className="bg-primary text-primary-foreground hover:bg-primary/90 px-4 py-2 rounded-lg text-sm transition-colors font-semibold shadow-md"
              >
                Confirm YES
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Brand Footer */}
      <footer className="border-t border-border mt-20 pt-8 max-w-6xl mx-auto px-6 text-center text-xs text-muted-foreground transition-colors">
        <p>done &middot; Google I/O Hackathon Core Style Spec</p>
        <p className="font-mono mt-1 text-[10px]">No inline style overrides allowed. Styled entirely via CSS Variables.</p>
      </footer>
    </div>
  );
}
