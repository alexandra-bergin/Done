import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';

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
  toolCalls: any[] | null;
  toolResults: any[] | null;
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
  });

  const createMemberMutation = useMutation({
    mutationFn: (variables: { name: string; role: 'parent' | 'kid'; phone?: string }) =>
      api.post('/api/visualizer/members', variables),
    onSuccess: () => {
      setNewMemberName('');
      setNewMemberPhone('');
      queryClient.invalidateQueries({ queryKey: ['visualizer', 'chat-logs'] });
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
    <div className="app-shell" style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <header className="app-header" style={{ borderBottom: '1px solid var(--border)', paddingBottom: '16px' }}>
        <div>
          <h1 className="app-title">Integration Visualizer</h1>
          <p className="app-subtitle">Developer Dashboard &amp; Channel Simulator</p>
        </div>
        <div style={{ display: 'flex', gap: '8px' }}>
          <Link to="/" style={{ textDecoration: 'none' }}>
            <button type="button" className="app-signout" style={{ background: 'var(--surface)' }}>
              Back to Calendar
            </button>
          </Link>
        </div>
      </header>

      {/* Tabs */}
      <nav style={{ display: 'flex', gap: '8px', borderBottom: '1px solid var(--border)', paddingBottom: '8px' }}>
        {(['chat', 'integrations', 'emails', 'members'] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            style={{
              padding: '8px 16px',
              borderRadius: 'var(--radius)',
              border: activeTab === tab ? 'none' : '1px solid var(--border)',
              background: activeTab === tab ? 'var(--accent)' : 'transparent',
              color: activeTab === tab ? 'var(--accent-fg)' : 'var(--text)',
              fontWeight: 600,
              textTransform: 'capitalize',
            }}
            onClick={() => setActiveTab(tab)}
          >
            {tab === 'chat' ? 'SMS Simulator' : tab}
          </button>
        ))}
      </nav>

      {/* Tab Contents */}
      <main style={{ minHeight: '400px' }}>
        {activeTab === 'chat' && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 340px', gap: '20px' }}>
            {/* Simulation Interface */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', background: 'var(--surface)', padding: '20px', borderRadius: 'var(--radius)', boxShadow: 'var(--shadow)' }}>
              <h2 style={{ margin: 0, fontSize: '1.25rem' }}>Simulated SMS Conversation</h2>
              
              <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
                <label style={{ fontSize: '0.9rem', color: 'var(--muted)', fontWeight: 600 }}>Sender Identity:</label>
                <select
                  value={fromPhone}
                  onChange={(e) => setFromPhone(e.target.value)}
                  style={{
                    padding: '8px 12px',
                    borderRadius: 'var(--radius)',
                    border: '1px solid var(--border)',
                    background: 'var(--bg)',
                    color: 'var(--text)',
                    flex: 1
                  }}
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
              <div
                style={{
                  height: '350px',
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius)',
                  background: 'var(--bg)',
                  padding: '16px',
                  overflowY: 'auto',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '12px',
                }}
              >
                {chatHistory.length === 0 ? (
                  <p style={{ color: 'var(--muted)', margin: 'auto', textAlign: 'center', fontSize: '0.95rem', fontStyle: 'italic' }}>
                    Select a sender identity above and type a message to start simulating SMS turns.
                  </p>
                ) : (
                  chatHistory.map((msg, i) => (
                    <div
                      key={i}
                      style={{
                        alignSelf: msg.role === 'user' ? 'flex-end' : 'flex-start',
                        maxWidth: '80%',
                        background: msg.role === 'user' ? 'var(--accent)' : 'var(--surface)',
                        color: msg.role === 'user' ? 'var(--accent-fg)' : 'var(--text)',
                        padding: '10px 14px',
                        borderRadius: 'var(--radius)',
                        boxShadow: '0 1px 2px rgba(0,0,0,0.05)',
                        border: msg.role === 'agent' ? '1px solid var(--border)' : 'none',
                      }}
                    >
                      <strong style={{ display: 'block', fontSize: '0.75rem', opacity: 0.8, marginBottom: '2px' }}>
                        {msg.sender}
                      </strong>
                      <span style={{ fontSize: '0.95rem', whiteSpace: 'pre-wrap' }}>{msg.text}</span>
                    </div>
                  ))
                )}
                {simulateSmsMutation.isPending && (
                  <div style={{ alignSelf: 'flex-start', background: 'var(--surface)', padding: '10px 14px', borderRadius: 'var(--radius)', border: '1px solid var(--border)' }}>
                    <span style={{ color: 'var(--muted)', fontSize: '0.9rem' }}>Agent thinking...</span>
                  </div>
                )}
              </div>

              {/* Input Form */}
              <form onSubmit={handleSendSms} style={{ display: 'flex', gap: '8px' }}>
                <input
                  type="text"
                  placeholder="Type a message (e.g. 'what is on tomorrow?' or 'YES' to confirm)"
                  value={smsText}
                  onChange={(e) => setSmsText(e.target.value)}
                  style={{
                    flex: 1,
                    padding: '12px',
                    borderRadius: 'var(--radius)',
                    border: '1px solid var(--border)',
                    background: 'var(--surface)',
                    color: 'var(--text)',
                    fontSize: '1rem',
                  }}
                />
                <button
                  type="submit"
                  disabled={simulateSmsMutation.isPending}
                  style={{
                    padding: '12px 24px',
                    background: 'var(--accent)',
                    color: 'var(--accent-fg)',
                    border: 'none',
                    borderRadius: 'var(--radius)',
                    fontWeight: 600,
                  }}
                >
                  Send
                </button>
              </form>
            </div>

            {/* Sidebar Details: Chat turns logs */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', background: 'var(--surface)', padding: '20px', borderRadius: 'var(--radius)', boxShadow: 'var(--shadow)' }}>
              <h3 style={{ margin: 0, fontSize: '1.1rem' }}>Audit Logs</h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', maxHeight: '420px', overflowY: 'auto', fontSize: '0.85rem' }}>
                {loadingLogs ? (
                  <p style={{ color: 'var(--muted)' }}>Loading turns...</p>
                ) : logsData?.turns.length === 0 ? (
                  <p style={{ color: 'var(--muted)', fontStyle: 'italic' }}>No turns in chat_turns yet.</p>
                ) : (
                  logsData?.turns.map((turn) => (
                    <div key={turn.id} style={{ padding: '8px', border: '1px solid var(--border)', borderRadius: '6px', background: 'var(--bg)' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                        <span style={{ fontWeight: 'bold', color: turn.role === 'user' ? 'var(--accent)' : 'var(--muted)' }}>
                          {turn.role.toUpperCase()}
                        </span>
                        <span style={{ color: 'var(--muted)', fontSize: '0.75rem' }}>
                          {new Date(turn.createdAt).toLocaleTimeString()}
                        </span>
                      </div>
                      <p style={{ margin: '4px 0', fontSize: '0.85rem', color: 'var(--text)' }}>
                        {turn.text ? turn.text : '[Tool execution details]'}
                      </p>
                      {turn.toolCalls && (
                        <div style={{ background: 'var(--surface)', padding: '4px', borderRadius: '4px', fontSize: '0.75rem', border: '1px solid var(--border)', marginTop: '4px' }}>
                          <span style={{ color: '#c4621d', fontWeight: 'bold' }}>Calls:</span> {turn.toolCalls.map((c: any) => c.name).join(', ')}
                        </div>
                      )}
                      {turn.latencyMs && (
                        <div style={{ fontSize: '0.7rem', color: 'var(--muted)', marginTop: '2px' }}>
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
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', background: 'var(--surface)', padding: '20px', borderRadius: 'var(--radius)', boxShadow: 'var(--shadow)' }}>
            <h2 style={{ margin: 0, fontSize: '1.25rem' }}>Integration Connections</h2>
            
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {loadingInteg ? (
                <p style={{ color: 'var(--muted)' }}>Loading integrations...</p>
              ) : integrationsData?.integrations.length === 0 ? (
                <div>
                  <p style={{ color: 'var(--muted)', fontStyle: 'italic' }}>No integrations configured. Set up OAuth in the parent dashboard.</p>
                  {/* Seed / Start OAuth */}
                  <a href="/auth/google" style={{ textDecoration: 'none' }}>
                    <button type="button" style={{ padding: '8px 16px', background: 'var(--accent)', color: 'var(--accent-fg)', border: 'none', borderRadius: 'var(--radius)' }}>
                      Connect Google Account (OAuth)
                    </button>
                  </a>
                </div>
              ) : (
                integrationsData?.integrations.map((integ) => (
                  <div key={integ.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 16px', border: '1px solid var(--border)', borderRadius: 'var(--radius)', background: 'var(--bg)' }}>
                    <div>
                      <strong style={{ fontSize: '1rem', color: 'var(--text)' }}>
                        {integ.adapterId === 'google_calendar' ? 'Google Calendar' : integ.adapterId === 'google-gmail' ? 'Gmail' : integ.adapterId}
                      </strong>
                      <div style={{ color: 'var(--muted)', fontSize: '0.8rem', marginTop: '2px' }}>
                        ID: {integ.id} | Owner: {members.find((m) => m.id === integ.ownerMemberId)?.name ?? 'None'}
                      </div>
                      {integ.lastSyncAt && (
                        <div style={{ color: 'var(--muted)', fontSize: '0.75rem', marginTop: '2px' }}>
                          Last Sync: {new Date(integ.lastSyncAt).toLocaleString()}
                        </div>
                      )}
                      {integ.lastError && (
                        <div style={{ color: 'var(--error)', fontSize: '0.75rem', marginTop: '2px', fontWeight: 'semibold' }}>
                          Error: {integ.lastError}
                        </div>
                      )}
                    </div>

                    <span
                      style={{
                        padding: '4px 10px',
                        borderRadius: '999px',
                        fontSize: '0.75rem',
                        fontWeight: 'bold',
                        textTransform: 'uppercase',
                        background: integ.status === 'active' ? '#3fb950' : '#d29922',
                        color: '#fff',
                      }}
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
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', background: 'var(--surface)', padding: '20px', borderRadius: 'var(--radius)', boxShadow: 'var(--shadow)' }}>
            <h2 style={{ margin: 0, fontSize: '1.25rem' }}>Gmail Intake Stream</h2>
            <p style={{ color: 'var(--muted)', margin: 0, fontSize: '0.9rem' }}>Emails retrieved via Gmail adapter (last 30 days)</p>
            
            <div style={{ overflowX: 'auto' }}>
              {loadingEmails ? (
                <p style={{ color: 'var(--muted)' }}>Loading emails...</p>
              ) : emailsData?.emails.length === 0 ? (
                <p style={{ color: 'var(--muted)', fontStyle: 'italic', padding: '20px 0' }}>No emails cached in SQLite yet.</p>
              ) : (
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.9rem', textAlign: 'left' }}>
                  <thead>
                    <tr style={{ borderBottom: '2px solid var(--border)' }}>
                      <th style={{ padding: '8px' }}>Sender</th>
                      <th style={{ padding: '8px' }}>Subject</th>
                      <th style={{ padding: '8px' }}>Body Snippet</th>
                      <th style={{ padding: '8px' }}>Received At</th>
                    </tr>
                  </thead>
                  <tbody>
                    {emailsData?.emails.map((email) => (
                      <tr key={email.id} style={{ borderBottom: '1px solid var(--border)' }}>
                        <td style={{ padding: '8px', fontWeight: 'bold', color: 'var(--text)', whiteSpace: 'nowrap' }}>
                          {email.fromAddr}
                        </td>
                        <td style={{ padding: '8px', color: 'var(--text)' }}>
                          {email.subject}
                        </td>
                        <td style={{ padding: '8px', color: 'var(--muted)', fontSize: '0.8rem', maxHeight: '40px', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {email.bodyText ? email.bodyText.slice(0, 100) + '...' : '(no body)'}
                        </td>
                        <td style={{ padding: '8px', color: 'var(--muted)', whiteSpace: 'nowrap', fontSize: '0.8rem' }}>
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
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px' }}>
            {/* Allowlisted Members List */}
            <div style={{ background: 'var(--surface)', padding: '20px', borderRadius: 'var(--radius)', boxShadow: 'var(--shadow)', display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <h2 style={{ margin: 0, fontSize: '1.25rem' }}>Allowlisted Members</h2>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {loadingLogs ? (
                  <p style={{ color: 'var(--muted)' }}>Loading family roster...</p>
                ) : members.length === 0 ? (
                  <p style={{ color: 'var(--muted)', fontStyle: 'italic' }}>No members allowlisted yet.</p>
                ) : (
                  members.map((member) => {
                    const memberChans = channelsList.filter((c) => c.familyMemberId === member.id);
                    return (
                      <div key={member.id} style={{ padding: '12px', border: '1px solid var(--border)', borderRadius: 'var(--radius)', background: 'var(--bg)' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                          <strong>{member.name}</strong>
                          <span style={{ fontSize: '0.8rem', padding: '2px 8px', borderRadius: '999px', background: member.role === 'parent' ? '#c4621d' : '#d68aa3', color: '#fff', textTransform: 'uppercase', fontWeight: 'bold' }}>
                            {member.role}
                          </span>
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.8rem', color: 'var(--muted)' }}>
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
            <div style={{ background: 'var(--surface)', padding: '20px', borderRadius: 'var(--radius)', boxShadow: 'var(--shadow)', display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <h2 style={{ margin: 0, fontSize: '1.25rem' }}>Add Simulated Member</h2>
              
              <form onSubmit={handleCreateMember} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <label style={{ fontSize: '0.85rem', color: 'var(--muted)', fontWeight: 600 }}>Name:</label>
                  <input
                    type="text"
                    value={newMemberName}
                    onChange={(e) => setNewMemberName(e.target.value)}
                    placeholder="e.g. Mom, Eva, Dad"
                    style={{
                      padding: '8px 12px',
                      borderRadius: 'var(--radius)',
                      border: '1px solid var(--border)',
                      background: 'var(--bg)',
                      color: 'var(--text)',
                    }}
                    required
                  />
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <label style={{ fontSize: '0.85rem', color: 'var(--muted)', fontWeight: 600 }}>Role:</label>
                  <select
                    value={newMemberRole}
                    onChange={(e) => setNewMemberRole(e.target.value as 'parent' | 'kid')}
                    style={{
                      padding: '8px 12px',
                      borderRadius: 'var(--radius)',
                      border: '1px solid var(--border)',
                      background: 'var(--bg)',
                      color: 'var(--text)',
                    }}
                  >
                    <option value="parent">Parent</option>
                    <option value="kid">Kid</option>
                  </select>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <label style={{ fontSize: '0.85rem', color: 'var(--muted)', fontWeight: 600 }}>Simulated Phone Number:</label>
                  <input
                    type="text"
                    value={newMemberPhone}
                    onChange={(e) => setNewMemberPhone(e.target.value)}
                    placeholder="e.g. +15551234567"
                    style={{
                      padding: '8px 12px',
                      borderRadius: 'var(--radius)',
                      border: '1px solid var(--border)',
                      background: 'var(--bg)',
                      color: 'var(--text)',
                    }}
                  />
                </div>

                <button
                  type="submit"
                  disabled={createMemberMutation.isPending}
                  style={{
                    padding: '10px 16px',
                    background: 'var(--accent)',
                    color: 'var(--accent-fg)',
                    border: 'none',
                    borderRadius: 'var(--radius)',
                    fontWeight: 600,
                    marginTop: '8px',
                  }}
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
