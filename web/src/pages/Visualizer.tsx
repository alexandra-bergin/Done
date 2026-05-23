import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { ToolCall, ToolResult } from '@family-center/shared';
import { api } from '../lib/api';
import { Terminal, Activity, Layers, Mail, Users, ArrowLeft } from 'lucide-react';

interface Integration {
  id: string;
  adapterId: string;
  ownerMemberId: string | null;
  status: 'pending' | 'active' | 'reauth_required' | 'error' | 'disabled';
  config: Record<string, unknown>;
  lastSyncAt: string | null;
  lastError: string | null;
}

interface Email {
  id: string;
  fromAddr: string;
  subject: string;
  bodyText: string | null;
  receivedAt: string;
  classification: string | null;
}

interface ChatTurnRecord {
  id: string;
  sessionId: string;
  role: 'user' | 'assistant' | 'tool';
  text: string | null;
  toolCalls: ToolCall[] | null;
  toolResults: ToolResult[] | null;
  createdAt: string;
  latencyMs: number | null;
  inputTokens: number | null;
  outputTokens: number | null;
}

interface ChatSession {
  id: string;
  channel: string;
  externalId: string;
  familyMemberId: string | null;
  lastTurnAt: string;
}

interface FamilyMember {
  id: string;
  name: string;
  role: 'parent' | 'kid';
  color: string;
}

interface MemberChannel {
  id: string;
  familyMemberId: string;
  channel: string;
  externalId: string;
}

interface LogsResponse {
  ok: boolean;
  turns: ChatTurnRecord[];
  sessions: ChatSession[];
  members: FamilyMember[];
  channels: MemberChannel[];
}

export function Visualizer() {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<'chat' | 'integrations' | 'emails' | 'members'>('chat');

  // Simulator State
  const [fromPhone, setFromPhone] = useState<string>('');
  const [smsText, setSmsText] = useState<string>('');
  const [chatHistory, setChatHistory] = useState<Array<{ sender: string; text: string; role: 'user' | 'agent' }>>([]);

  // Create Member State
  const [newMemberName, setNewMemberName] = useState('');
  const [newMemberRole, setNewMemberRole] = useState<'parent' | 'kid'>('parent');
  const [newMemberPhone, setNewMemberPhone] = useState('');

  // Queries
  const { data: integrationsData, isLoading: loadingInteg } = useQuery<{ ok: boolean; integrations: Integration[] }>({
    queryKey: ['visualizer', 'integrations'],
    queryFn: () => api.get('/api/visualizer/integrations'),
  });

  const { data: emailsData, isLoading: loadingEmails } = useQuery<{ ok: boolean; emails: Email[] }>({
    queryKey: ['visualizer', 'emails'],
    queryFn: () => api.get('/api/visualizer/emails'),
  });

  const { data: logsData, isLoading: loadingLogs } = useQuery<LogsResponse>({
    queryKey: ['visualizer', 'chat-logs'],
    queryFn: () => api.get('/api/visualizer/chat-logs'),
  });

  const members = logsData?.members ?? [];
  const channelsList = logsData?.channels ?? [];

  // Mutations
  const simulateSmsMutation = useMutation({
    mutationFn: (variables: { fromPhone: string; text: string }) =>
      api.post<{ ok: boolean; replies: string[] }>('/api/visualizer/simulate-sms', variables),
    onSuccess: (data, variables) => {
      // Append replies to history
      const newTurns: Array<{ sender: string; text: string; role: 'user' | 'agent' }> = [
        { sender: 'You', text: variables.text, role: 'user' },
      ];
      data.replies.forEach((reply) => {
        newTurns.push({ sender: 'Agent', text: reply, role: 'agent' });
      });
      setChatHistory((prev) => [...prev, ...newTurns]);
      setSmsText('');
      // Refresh database logs
      queryClient.invalidateQueries({ queryKey: ['visualizer', 'chat-logs'] });
      queryClient.invalidateQueries({ queryKey: ['events'] });
    },
    onError: (err) => {
      console.error('simulate-sms failed', err);
      alert(`Failed to send SMS: ${err instanceof Error ? err.message : 'unknown error'}`);
    },
  });

  const createMemberMutation = useMutation({
    mutationFn: (variables: { name: string; role: 'parent' | 'kid'; phone?: string }) =>
      api.post('/api/visualizer/members', variables),
    onSuccess: () => {
      setNewMemberName('');
      setNewMemberPhone('');
      queryClient.invalidateQueries({ queryKey: ['visualizer', 'chat-logs'] });
    },
    onError: (err) => {
      console.error('create-member failed', err);
      alert(`Failed to add member: ${err instanceof Error ? err.message : 'unknown error'}`);
    },
  });

  function handleSendSms(e: React.FormEvent) {
    e.preventDefault();
    if (!fromPhone) {
      alert('Please select or enter a sender phone number.');
      return;
    }
    if (!smsText.trim()) return;
    simulateSmsMutation.mutate({ fromPhone, text: smsText });
  }

  function handleCreateMember(e: React.FormEvent) {
    e.preventDefault();
    if (!newMemberName.trim()) return;
    createMemberMutation.mutate({
      name: newMemberName,
      role: newMemberRole,
      phone: newMemberPhone.trim() || undefined,
    });
  }

  return (
    <div className="app-shell flex flex-col gap-5">
      <header className="app-header border-b border-border pb-4 transition-colors flex items-center justify-between">
        <div className="flex items-center gap-3">
          <img src="/logo.png" alt="done logo" className="h-11 object-contain" />
          <div className="h-8 w-px bg-border flex-shrink-0"></div>
          <div>
            <h1 className="text-lg font-heading font-extrabold tracking-tight text-foreground leading-none">
              Integration Visualizer
            </h1>
            <p className="text-muted-foreground text-xs mt-1">Developer Dashboard &amp; Channel Simulator</p>
          </div>
        </div>
        <div className="flex gap-2">
          <Link to="/" className="no-underline">
            <button type="button" className="app-signout bg-card border border-border rounded-lg px-4 py-2 hover:bg-muted font-semibold text-foreground text-sm transition-colors shadow-sm">
              <span className="flex items-center gap-1.5"><ArrowLeft className="w-4 h-4" /> Back to Calendar</span>
            </button>
          </Link>
        </div>
      </header>

      {/* Tabs Menu */}
      <nav className="flex gap-2 border-b border-border pb-2 transition-colors">
        {(['chat', 'integrations', 'emails', 'members'] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            className={`px-4 py-2 rounded-lg font-semibold capitalize border transition-all text-sm ${
              activeTab === tab 
                ? 'border-transparent bg-primary text-primary-foreground shadow-sm' 
                : 'border-border bg-transparent text-foreground hover:bg-muted'
            }`}
            onClick={() => setActiveTab(tab)}
          >
            {tab === 'chat' ? 'SMS Simulator' : tab}
          </button>
        ))}
      </nav>

      {/* Tab Contents */}
      <main className="min-h-[400px]">
        {activeTab === 'chat' && (
          <div className="grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-5 items-start">
            {/* Simulation Interface */}
            <div className="flex flex-col gap-4 bg-card p-5 rounded-xl border border-border shadow-sm transition-colors">
              <h2 className="m-0 text-lg font-heading font-bold text-foreground flex items-center gap-2">
                <Terminal className="w-4 h-4 text-primary" /> Simulated SMS Conversation
              </h2>
              
              <div className="flex gap-3 items-center">
                <label className="text-sm text-muted-foreground font-semibold">Sender Identity:</label>
                <select
                  value={fromPhone}
                  onChange={(e) => setFromPhone(e.target.value)}
                  className="px-3 py-2 rounded-lg border border-border bg-background text-foreground flex-1 focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all text-sm"
                >
                  <option value="">-- Choose allowlisted member --</option>
                  {channelsList
                    .filter((c) => c.channel === 'visualizer' || c.channel === 'sms')
                    .map((c) => {
                      const member = members.find((m) => m.id === c.familyMemberId);
                      return (
                        <option key={c.id} value={c.externalId}>
                          {member ? `${member.name} (${member.role})` : 'Unknown'} - {c.externalId}
                        </option>
                      );
                    })}
                  <option value="+19998887777">Unregistered Number (+19998887777)</option>
                </select>
              </div>

              {/* Chat Window */}
              <div className="h-[350px] border border-border rounded-lg bg-background p-4 overflow-y-auto flex flex-col gap-3 transition-colors">
                {chatHistory.length === 0 ? (
                  <p className="text-muted-foreground m-auto text-center text-sm italic max-w-xs leading-relaxed">
                    Select a sender identity above and type a message to start simulating SMS turns.
                  </p>
                ) : (
                  chatHistory.map((msg, i) => (
                    <div
                      key={i}
                      className={`max-w-[80%] px-3.5 py-2.5 rounded-lg shadow-sm border ${
                        msg.role === 'user' 
                          ? 'self-end bg-primary text-primary-foreground border-transparent' 
                          : 'self-start bg-card text-foreground border-border'
                      }`}
                    >
                      <strong className="block text-xs opacity-80 mb-0.5 font-bold">
                        {msg.sender}
                      </strong>
                      <span className="text-sm whitespace-pre-wrap leading-relaxed">{msg.text}</span>
                    </div>
                  ))
                )}
                {simulateSmsMutation.isPending && (
                  <div className="self-start bg-card px-3.5 py-2.5 rounded-lg border border-border animate-pulse shadow-sm">
                    <span className="text-muted-foreground text-sm font-semibold">Agent thinking...</span>
                  </div>
                )}
              </div>

              {/* Input Form */}
              <form onSubmit={handleSendSms} className="flex gap-2">
                <input
                  type="text"
                  placeholder="Type a message (e.g. 'what is on tomorrow?' or 'YES' to confirm)"
                  value={smsText}
                  onChange={(e) => setSmsText(e.target.value)}
                  className="flex-1 px-4 py-3 rounded-lg border border-border bg-card text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all"
                />
                <button
                  type="submit"
                  disabled={simulateSmsMutation.isPending}
                  className="px-6 py-3 bg-primary text-primary-foreground border-none rounded-lg font-semibold hover:bg-primary/95 transition-colors shadow-sm"
                >
                  Send
                </button>
              </form>
            </div>

            {/* Sidebar Details: Chat turns logs */}
            <div className="flex flex-col gap-4 bg-card p-5 rounded-xl border border-border shadow-sm transition-colors">
              <h3 className="m-0 text-base font-heading font-bold text-foreground flex items-center gap-2">
                <Activity className="w-4 h-4 text-primary" /> Audit Logs
              </h3>
              <div className="flex flex-col gap-2.5 max-h-[420px] overflow-y-auto text-sm">
                {loadingLogs ? (
                  <p className="text-muted-foreground">Loading turns...</p>
                ) : logsData?.turns.length === 0 ? (
                  <p className="text-muted-foreground font-style-italic">No turns in chat_turns yet.</p>
                ) : (
                  logsData?.turns.map((turn) => (
                    <div key={turn.id} className="p-3 border border-border rounded-lg bg-background flex flex-col gap-1 shadow-sm transition-colors">
                      <div className="flex justify-between items-center mb-1">
                        <span className={`font-bold uppercase text-[10px] tracking-wider ${
                          turn.role === 'user' ? 'text-primary' : 'text-muted-foreground'
                        }`}>
                          {turn.role.toUpperCase()}
                        </span>
                        <span className="text-muted-foreground text-xs">
                          {new Date(turn.createdAt).toLocaleTimeString()}
                        </span>
                      </div>
                      <p className="my-1 text-xs text-foreground font-mono leading-relaxed">
                        {turn.text ? turn.text : '[Tool execution details]'}
                      </p>
                      {turn.toolCalls && (
                        <div className="bg-card p-1.5 rounded border border-border text-[11px] mt-1">
                          <span className="text-primary font-bold">Calls:</span> {turn.toolCalls.map((c) => c.name).join(', ')}
                        </div>
                      )}
                      {turn.latencyMs && (
                        <div className="text-[10px] text-muted-foreground mt-1">
                          Latency: {turn.latencyMs}ms | Tokens: In {turn.inputTokens} / Out {turn.outputTokens}
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {activeTab === 'integrations' && (
          <div className="flex flex-col gap-4 bg-card p-5 rounded-xl border border-border shadow-sm transition-colors">
            <h2 className="m-0 text-lg font-heading font-bold text-foreground flex items-center gap-2">
              <Layers className="w-4 h-4 text-primary" /> Integration Connections
            </h2>
            
            <div className="flex flex-col gap-3">
              {loadingInteg ? (
                <p className="text-muted-foreground">Loading integrations...</p>
              ) : integrationsData?.integrations.length === 0 ? (
                <div>
                  <p className="text-muted-foreground italic mb-3">No integrations configured. Set up OAuth in the parent dashboard.</p>
                  <a href="/auth/google" className="no-underline">
                    <button type="button" className="px-4 py-2 bg-primary text-primary-foreground border-none rounded-lg hover:bg-primary/95 transition-colors font-semibold shadow-sm text-sm">
                      Connect Google Account (OAuth)
                    </button>
                  </a>
                </div>
              ) : (
                integrationsData?.integrations.map((integ) => (
                  <div key={integ.id} className="flex justify-between items-center p-4 border border-border rounded-lg bg-background shadow-sm transition-colors">
                    <div>
                      <strong className="text-sm font-bold text-foreground block">
                        {integ.adapterId === 'google_calendar' ? 'Google Calendar' : integ.adapterId === 'google-gmail' ? 'Gmail' : integ.adapterId}
                      </strong>
                      <div className="text-xs text-muted-foreground mt-0.5">
                        ID: {integ.id} | Owner: {members.find((m) => m.id === integ.ownerMemberId)?.name ?? 'None'}
                      </div>
                      {integ.lastSyncAt && (
                        <div className="text-xs text-muted-foreground mt-0.5">
                          Last Sync: {new Date(integ.lastSyncAt).toLocaleString()}
                        </div>
                      )}
                      {integ.lastError && (
                        <div className="text-xs text-destructive mt-0.5 font-semibold">
                          Error: {integ.lastError}
                        </div>
                      )}
                    </div>

                    <span
                      className={`px-2.5 py-1 rounded-full text-xs font-bold uppercase text-white ${
                        integ.status === 'active' ? 'bg-green-600' : 'bg-yellow-600'
                      }`}
                    >
                      {integ.status}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {activeTab === 'emails' && (
          <div className="flex flex-col gap-4 bg-card p-5 rounded-xl border border-border shadow-sm transition-colors">
            <h2 className="m-0 text-lg font-heading font-bold text-foreground flex items-center gap-2">
              <Mail className="w-4 h-4 text-primary" /> Gmail Intake Stream
            </h2>
            <p className="text-muted-foreground -mt-2 text-xs">Emails retrieved via Gmail adapter (last 30 days)</p>
            
            <div className="overflow-x-auto">
              {loadingEmails ? (
                <p className="text-muted-foreground">Loading emails...</p>
              ) : emailsData?.emails.length === 0 ? (
                <p className="text-muted-foreground italic py-6 text-center">No emails cached in SQLite yet.</p>
              ) : (
                <table className="w-full border-collapse text-sm text-left">
                  <thead>
                    <tr className="border-b-2 border-border">
                      <th className="p-3 font-semibold text-muted-foreground text-xs uppercase tracking-wider">Sender</th>
                      <th className="p-3 font-semibold text-muted-foreground text-xs uppercase tracking-wider">Subject</th>
                      <th className="p-3 font-semibold text-muted-foreground text-xs uppercase tracking-wider">Body Snippet</th>
                      <th className="p-3 font-semibold text-muted-foreground text-xs uppercase tracking-wider">Received At</th>
                    </tr>
                  </thead>
                  <tbody>
                    {emailsData?.emails.map((email) => (
                      <tr key={email.id} className="border-b border-border hover:bg-muted/10 transition-colors">
                        <td className="p-3 font-bold text-foreground whitespace-nowrap">
                          {email.fromAddr}
                        </td>
                        <td className="p-3 text-foreground">
                          {email.subject}
                        </td>
                        <td className="p-3 text-xs text-muted-foreground max-w-[300px] truncate">
                          {email.bodyText ? email.bodyText.slice(0, 100) + '...' : '(no body)'}
                        </td>
                        <td className="p-3 text-xs text-muted-foreground whitespace-nowrap">
                          {new Date(email.receivedAt).toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}

        {activeTab === 'members' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 items-start">
            {/* Allowlisted Members List */}
            <div className="flex flex-col gap-4 bg-card p-5 rounded-xl border border-border shadow-sm transition-colors">
              <h2 className="m-0 text-lg font-heading font-bold text-foreground flex items-center gap-2">
                <Users className="w-4 h-4 text-primary" /> Allowlisted Members
              </h2>
              <div className="flex flex-col gap-3">
                {loadingLogs ? (
                  <p className="text-muted-foreground">Loading family roster...</p>
                ) : members.length === 0 ? (
                  <p className="text-muted-foreground italic">No members allowlisted yet.</p>
                ) : (
                  members.map((member) => {
                    const memberChans = channelsList.filter((c) => c.familyMemberId === member.id);
                    return (
                      <div key={member.id} className="p-4 border border-border rounded-lg bg-background flex flex-col gap-2 shadow-sm transition-colors">
                        <div className="flex justify-between items-center mb-1">
                          <strong className="text-foreground">{member.name}</strong>
                          <span className={`text-xs px-2.5 py-0.5 rounded-full text-white uppercase font-bold ${
                            member.role === 'parent' ? 'bg-primary' : 'bg-pink-600'
                          }`}>
                            {member.role}
                          </span>
                        </div>
                        <div className="flex flex-col gap-1 text-xs text-muted-foreground">
                          {memberChans.length === 0 ? (
                            <span>No communication channels registered.</span>
                          ) : (
                            memberChans.map((chan) => (
                              <span key={chan.id}>
                                • {chan.channel.toUpperCase()}: {chan.externalId}
                              </span>
                            ))
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Add New Simulated Member */}
            <div className="flex flex-col gap-4 bg-card p-5 rounded-xl border border-border shadow-sm transition-colors">
              <h2 className="m-0 text-lg font-heading font-bold text-foreground">Add Simulated Member</h2>
              
              <form onSubmit={handleCreateMember} className="flex flex-col gap-3">
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-semibold text-muted-foreground">Name:</label>
                  <input
                    type="text"
                    value={newMemberName}
                    onChange={(e) => setNewMemberName(e.target.value)}
                    placeholder="e.g. Mom, Eva, Dad"
                    className="px-3 py-2 rounded-lg border border-border bg-background text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all"
                    required
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-semibold text-muted-foreground">Role:</label>
                  <select
                    value={newMemberRole}
                    onChange={(e) => setNewMemberRole(e.target.value as 'parent' | 'kid')}
                    className="px-3 py-2 rounded-lg border border-border bg-background text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all"
                  >
                    <option value="parent">Parent</option>
                    <option value="kid">Kid</option>
                  </select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-semibold text-muted-foreground">Simulated Phone Number:</label>
                  <input
                    type="text"
                    value={newMemberPhone}
                    onChange={(e) => setNewMemberPhone(e.target.value)}
                    placeholder="e.g. +15551234567"
                    className="px-3 py-2 rounded-lg border border-border bg-background text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all"
                  />
                </div>

                <button
                  type="submit"
                  disabled={createMemberMutation.isPending}
                  className="px-4 py-2.5 bg-primary text-primary-foreground border-none rounded-lg font-semibold hover:bg-primary/95 transition-colors shadow-sm text-sm mt-2"
                >
                  {createMemberMutation.isPending ? 'Adding...' : 'Add Member & Link Channel'}
                </button>
              </form>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
