import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { ArrowLeft, Trash2, StickyNote, Plus, Tag, Users } from 'lucide-react';

interface Note {
  id: string;
  authorId: string;
  authorName: string | null;
  authorColor: string | null;
  title: string;
  content: string;
  taggedMemberIds: string[];
  createdAt: string;
  updatedAt: string;
}

interface NotesResponse {
  ok: boolean;
  notes: Note[];
}

interface FamilyMember {
  id: string;
  name: string;
  role: 'parent' | 'kid';
  color: string;
}

interface MembersResponse {
  ok: boolean;
  members: FamilyMember[];
}

export function Notes() {
  const queryClient = useQueryClient();

  // Form State
  const [authorId, setAuthorId] = useState('');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [taggedIds, setTaggedIds] = useState<string[]>([]);

  // Queries
  const { data: notesData, isLoading: loadingNotes } = useQuery<NotesResponse>({
    queryKey: ['notes'],
    queryFn: () => api.get('/api/notes'),
  });

  const { data: membersData, isLoading: loadingMembers } = useQuery<MembersResponse>({
    queryKey: ['members'],
    queryFn: () => api.get('/api/settings/members'),
  });

  const notesList = notesData?.notes ?? [];
  const members = membersData?.members ?? [];

  // Mutations
  const createNoteMutation = useMutation({
    mutationFn: (variables: { authorId: string; title: string; content: string; taggedMemberIds: string[] }) =>
      api.post<{ ok: boolean; note: Note }>('/api/notes', variables),
    onSuccess: () => {
      setTitle('');
      setContent('');
      setTaggedIds([]);
      queryClient.invalidateQueries({ queryKey: ['notes'] });
      queryClient.invalidateQueries({ queryKey: ['alerts'] }); // Refresh dashboard alerts
    },
    onError: (err) => {
      console.error('Create note failed', err);
      alert(`Failed to add note: ${err instanceof Error ? err.message : 'unknown error'}`);
    },
  });

  const deleteNoteMutation = useMutation({
    mutationFn: (id: string) => api.delete<{ ok: boolean }>(`/api/notes/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notes'] });
      queryClient.invalidateQueries({ queryKey: ['alerts'] }); // Refresh dashboard alerts
    },
    onError: (err) => {
      console.error('Delete note failed', err);
      alert(`Failed to delete note: ${err instanceof Error ? err.message : 'unknown error'}`);
    },
  });

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!authorId) {
      alert('Please select an author.');
      return;
    }
    if (!title.trim() || !content.trim()) {
      alert('Title and content are required.');
      return;
    }
    createNoteMutation.mutate({
      authorId,
      title: title.trim(),
      content: content.trim(),
      taggedMemberIds: taggedIds,
    });
  }

  function handleToggleTag(memberId: string) {
    setTaggedIds((prev) =>
      prev.includes(memberId) ? prev.filter((id) => id !== memberId) : [...prev, memberId]
    );
  }

  function handleDelete(id: string) {
    if (confirm('Are you sure you want to delete this note? Associated notifications will also be removed.')) {
      deleteNoteMutation.mutate(id);
    }
  }

  return (
    <div className="app-shell flex flex-col gap-6">
      {/* Header */}
      <header className="app-header border-b border-border pb-4 transition-colors flex items-center justify-between">
        <div className="flex items-center gap-3">
          <img src="/logo.png" alt="done logo" className="h-11 object-contain" />
          <div className="h-8 w-px bg-border flex-shrink-0"></div>
          <div>
            <h1 className="text-lg font-heading font-extrabold tracking-tight text-foreground leading-none">
              Family Chalkboard &amp; Notes
            </h1>
            <p className="text-muted-foreground text-xs mt-1">Leave notes and tag other family members</p>
          </div>
        </div>
        <div>
          <Link to="/" className="no-underline">
            <button
              type="button"
              className="app-signout bg-card border border-border rounded-lg px-4 py-2 hover:bg-muted font-semibold text-foreground text-sm transition-colors shadow-sm"
            >
              <span className="flex items-center gap-1.5">
                <ArrowLeft className="w-4 h-4" /> Back to Dashboard
              </span>
            </button>
          </Link>
        </div>
      </header>

      {/* Main Content Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-[380px_1fr] gap-6 items-start">
        {/* Left Column: Create Note Form */}
        <section className="bg-card p-6 rounded-xl border border-border shadow-sm flex flex-col gap-4">
          <h2 className="m-0 text-base font-heading font-bold text-foreground flex items-center gap-2 border-b border-border pb-2">
            <Plus className="w-4 h-4 text-primary" /> Create Note
          </h2>

          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            {/* Author Selection */}
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-bold text-muted-foreground">Who is writing this note?</label>
              <select
                value={authorId}
                onChange={(e) => setAuthorId(e.target.value)}
                className="px-3 py-2 rounded-lg border border-border bg-background text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all"
                required
              >
                <option value="">-- Select Member --</option>
                {loadingMembers ? (
                  <option disabled>Loading roster...</option>
                ) : (
                  members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} ({m.role})
                    </option>
                  ))
                )}
              </select>
            </div>

            {/* Note Title */}
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-bold text-muted-foreground">Title</label>
              <input
                type="text"
                placeholder="e.g. Shopping List, Soccer Gear"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="px-3 py-2 rounded-lg border border-border bg-background text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all"
                required
              />
            </div>

            {/* Note Content */}
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-bold text-muted-foreground">Content</label>
              <textarea
                placeholder="Write your note details here..."
                value={content}
                onChange={(e) => setContent(e.target.value)}
                rows={5}
                className="px-3 py-2 rounded-lg border border-border bg-background text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all resize-none"
                required
              />
            </div>

            {/* Tag Family Members */}
            <div className="flex flex-col gap-2">
              <label className="text-xs font-bold text-muted-foreground flex items-center gap-1">
                <Tag className="w-3.5 h-3.5" /> Tag Family Members (Creates alert)
              </label>
              <div className="flex flex-col gap-1.5 max-h-[150px] overflow-y-auto border border-border rounded-lg p-2.5 bg-background">
                {loadingMembers ? (
                  <p className="text-xs text-muted-foreground">Loading members...</p>
                ) : members.length === 0 ? (
                  <p className="text-xs text-muted-foreground italic">No members allowlisted.</p>
                ) : (
                  members.map((m) => (
                    <label key={m.id} className="flex items-center gap-2.5 text-sm cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={taggedIds.includes(m.id)}
                        onChange={() => handleToggleTag(m.id)}
                        disabled={authorId === m.id} // Disable tagging yourself
                        className="rounded border-border text-primary focus:ring-primary h-4 w-4"
                      />
                      <span className="text-foreground" style={{ fontWeight: taggedIds.includes(m.id) ? 600 : 400 }}>
                        {m.name}
                      </span>
                    </label>
                  ))
                )}
              </div>
            </div>

            {/* Submit */}
            <button
              type="submit"
              disabled={createNoteMutation.isPending}
              className="px-4 py-2.5 bg-primary text-primary-foreground border-none rounded-lg font-bold hover:bg-primary/95 transition-colors shadow-sm text-sm mt-2 flex items-center justify-center gap-1.5"
            >
              {createNoteMutation.isPending ? 'Saving...' : (
                <>
                  <Plus className="w-4 h-4" /> Save Note
                </>
              )}
            </button>
          </form>
        </section>

        {/* Right Column: Notes List */}
        <section className="flex flex-col gap-4">
          <h2 className="m-0 text-base font-heading font-bold text-foreground flex items-center gap-2 border-b border-border pb-2">
            <StickyNote className="w-4 h-4 text-primary" /> Active Notes ({notesList.length})
          </h2>

          {loadingNotes ? (
            <p className="text-muted-foreground text-sm italic">Loading notes...</p>
          ) : notesList.length === 0 ? (
            <div className="bg-card border border-border border-dashed p-10 rounded-xl text-center">
              <p className="text-muted-foreground text-sm italic m-0">No notes written on the board yet.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {notesList.map((note) => (
                <article
                  key={note.id}
                  className="bg-card border border-border rounded-xl p-5 shadow-sm transition-colors flex flex-col justify-between gap-4"
                >
                  <div className="flex flex-col gap-2.5">
                    {/* Header */}
                    <div className="flex justify-between items-start gap-2">
                      <h3 className="m-0 text-sm font-bold text-foreground leading-snug">{note.title}</h3>
                      <button
                        type="button"
                        onClick={() => handleDelete(note.id)}
                        disabled={deleteNoteMutation.isPending}
                        className="text-muted-foreground hover:text-destructive transition-colors p-1 rounded hover:bg-muted"
                        title="Delete Note"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    {/* Metadata: Author + Date */}
                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                      <span>By:</span>
                      <span
                        className="font-bold px-2 py-0.5 rounded-full text-white text-[10px] uppercase"
                        style={{ backgroundColor: note.authorColor ?? '#888888' }}
                      >
                        {note.authorName ?? 'Unknown'}
                      </span>
                      <span className="opacity-60">•</span>
                      <span>{new Date(note.createdAt).toLocaleDateString()}</span>
                    </div>

                    {/* Content */}
                    <p className="text-xs text-foreground leading-relaxed whitespace-pre-wrap mt-1">
                      {note.content}
                    </p>
                  </div>

                  {/* Tagged Badges */}
                  {note.taggedMemberIds.length > 0 && (
                    <div className="border-t border-border/60 pt-3 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                      <span className="flex items-center gap-0.5">
                        <Users className="w-3.5 h-3.5" /> Tagged:
                      </span>
                      {note.taggedMemberIds.map((tid) => {
                        const taggedMember = members.find((m) => m.id === tid);
                        return (
                          <span
                            key={tid}
                            className="px-2 py-0.5 rounded-md text-[10px] font-semibold text-card-foreground border border-border"
                            style={{ borderLeft: `3px solid ${taggedMember?.color ?? '#888888'}` }}
                          >
                            {taggedMember ? taggedMember.name : 'Unknown'}
                          </span>
                        );
                      })}
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
