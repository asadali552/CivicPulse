import React, { useState } from 'react';
import Icon from './Icon.jsx';
import { CivicButton, CivicDialog, CivicInput, CivicPhoto, CivicState, EvidencePair } from './CivicUI.jsx';
import { api } from '../lib/api.js';
import { jsonRequest, postLink, sharePost, useCivicPages } from '../lib/civicParticipation.js';
import { scopedPath } from '../lib/useCivicHome.js';
import { localDateTime } from '../lib/tracking.js';

const topics = {
  discussion: 'Civic discussion', suggestion: 'Suggestion', initiative: 'Community initiative', cleanup: 'Cleanup',
  official_update: 'Official announcement', infrastructure_progress: 'Infrastructure progress',
  completed_project: 'Completed project', verified_resolution: 'Verified resolution',
};
const citizenTopics = ['discussion', 'suggestion', 'initiative', 'cleanup'];
const officialTopics = ['official_update', 'infrastructure_progress', 'completed_project', 'verified_resolution', 'initiative'];
const filters = [
  ['latest', 'Latest', 'clock'], ['nearby', 'Nearby', 'map-pin'], ['official', 'Official updates', 'landmark'],
  ['discussion', 'Civic discussions', 'message-circle'], ['initiative', 'Community initiatives', 'users'],
];
const postPath = id => `/community/posts/${encodeURIComponent(id)}`;

function UserAvatar({ name, official }) {
  return <span className="participation-avatar" aria-hidden="true">
    {official ? <Icon name="landmark" /> : name?.trim()[0]?.toUpperCase() || <Icon name="user" />}
  </span>;
}

export function CitySelect({ cities, value, onChange, empty = 'All cities', required = false }) {
  return <label className="civic-field participation-city">City<select aria-label="City" value={value} required={required} onChange={event => onChange(event.target.value)}>
    <option value="">{empty}</option>
    {cities.map(city => <option key={city.city_id} value={city.city_id}>{city.name}</option>)}
  </select></label>;
}

export function PageFeedback({ resource, empty }) {
  return <>
    {resource.error ? <CivicState state="error" error={resource.error} onRetry={resource.retry} />
      : resource.busy ? <CivicState state="loading" />
      : !resource.items.length && <CivicState empty={empty} />}
    {resource.next && !resource.error && <CivicButton className="participation-more" onClick={resource.loadMore} disabled={resource.busy}>Load more</CivicButton>}
  </>;
}

function PostEditor({ post, location, user, onClose, onSaved }) {
  const official = user.permissions?.includes('community:official');
  const scoped = user.account_role === 'authority';
  const scopes = user.scopes || [];
  const cities = location.catalog.cities.filter(city => !scoped || scopes.some(scope => scope.city_id === city.city_id));
  const [cityId, setCityId] = useState(() => cities.some(city => city.city_id === location.cityId) ? location.cityId : cities.length === 1 ? cities[0].city_id : '');
  const [department, setDepartment] = useState('');
  const [topic, setTopic] = useState(post?.topic || '');
  const [message, setMessage] = useState(post?.message || '');
  const [category, setCategory] = useState(official ? 'official_update' : 'discussion');
  const [files, setFiles] = useState([]);
  const [existing, setExisting] = useState(post?.post_id || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const citiesDepartments = scopes.filter(scope => scope.city_id === cityId).map(scope => scope.department);

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const values = new FormData(event.currentTarget);
    let id = existing;
    setError('');
    setBusy(true);
    try {
      if (!id) {
        if (files.length > 3) throw new Error('Choose up to three photos.');
        const created = await api('/community/posts', jsonRequest('POST', {
          city_id: cityId, neighborhood: values.get('neighborhood') || null, category, topic, message,
          complaint_id: values.get('complaint_id')?.trim().toUpperCase() || null,
          ...(official ? { department: department.trim() } : {}),
        }));
        id = created.post_id;
        setExisting(id);
      } else if (post) {
        await api(postPath(id), jsonRequest('PATCH', { topic, message }));
      }
      for (const file of files) {
        const data = new FormData();
        data.set('image', file);
        await api(`${postPath(id)}/media`, { method: 'POST', body: data });
        setFiles(previous => previous.slice(1));
      }
      const saved = await api(postPath(id));
      onSaved(saved);
    } catch (error) {
      setError(id && !post ? `Your post is live. ${error.message}` : error.message);
    } finally {
      setBusy(false);
    }
  }

  return <CivicDialog title={post ? 'Edit post' : official ? 'Publish an official update' : 'Create post'}
    onClose={() => { if (!busy) { if (existing && !post) onSaved(null); else onClose(); } }}>
    <form className="participation-form" onSubmit={submit}>
      {!existing && <>
        <CitySelect cities={cities} value={cityId} onChange={value => { setCityId(value); setDepartment(''); }} empty="Choose a city" required />
        {cities.find(city => city.city_id === cityId)?.neighborhoods?.length > 0 && <label className="civic-field">Neighborhood
          <select aria-label="Neighborhood" key={cityId} name="neighborhood"><option value="">Optional</option>
            {cities.find(city => city.city_id === cityId).neighborhoods.map(name => <option key={name}>{name}</option>)}
          </select>
        </label>}
        {official && (scoped ? <label className="civic-field">Department
          <select aria-label="Department" value={department} onChange={event => setDepartment(event.target.value)} required>
            <option value="">Choose your department</option>
            {citiesDepartments.map(name => <option key={name}>{name}</option>)}
          </select>
        </label> : <CivicInput label="Department" value={department} onChange={event => setDepartment(event.target.value)} maxLength={120} required />)}
        <label className="civic-field">Category<select aria-label="Category" value={category} onChange={event => setCategory(event.target.value)}>
          {(official ? officialTopics : citizenTopics).map(key => <option key={key} value={key}>{topics[key]}</option>)}
        </select></label>
        <CivicInput label={category === 'verified_resolution' ? 'Public report ID' : 'Public report ID (optional)'} name="complaint_id"
          maxLength={80} required={category === 'verified_resolution'} />
      </>}
      {(!existing || post) && <>
        <CivicInput label="Title" value={topic} onChange={event => setTopic(event.target.value)} minLength={3} maxLength={120} required />
        <label className="civic-field">Post text<textarea rows={4} value={message} minLength={5} maxLength={4000} required onChange={event => setMessage(event.target.value)} /></label>
      </>}
      {!post && !existing && <label className="civic-field">Photos (optional, up to 3)
        <input type="file" multiple accept="image/jpeg,image/png,image/webp,image/gif" onChange={event => setFiles(Array.from(event.target.files))} />
      </label>}
      {existing && !post && files.length > 0 && <p>{files.length} {files.length === 1 ? 'photo remaining' : 'photos remaining'}</p>}
      {error && <p className="civic-error" role="alert">{error}</p>}
      <CivicButton type="submit" className="report-primary" disabled={busy}>{busy ? 'Saving…' : post ? 'Save changes' : existing ? 'Retry' : 'Publish post'}</CivicButton>
    </form>
  </CivicDialog>;
}

function ContentAction({ action, onClose, onComplete }) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const title = action.mode === 'delete' ? 'Delete content' : action.mode === 'report' ? 'Report inappropriate content' : 'Review flagged content';
  async function submit(event) {
    event.preventDefault();
    const mode = action.mode;
    const moderation = mode === 'moderate';
    const outcome = event.nativeEvent.submitter?.value;
    const key = `${action.type}/${encodeURIComponent(action.id)}`;
    setBusy(true);
    setError('');
    try {
      if (moderation) await api(`/community/moderation/${key}`, jsonRequest('PATCH', { action: outcome, reason }));
      else if (mode === 'report') await api(`/community/${key}/report`, jsonRequest('POST', { reason }));
      else await api(`/community/${key}`, { method: 'DELETE' });
      onComplete(outcome);
    } catch (error) { setError(error.message); }
    finally { setBusy(false); }
  }
  return <CivicDialog title={title} onClose={() => { if (!busy) onClose(); }}>
    <form className="participation-form" onSubmit={submit}>
      {action.mode === 'delete' ? <p>Delete this {action.type === 'posts' ? 'post' : 'comment'} from the public feed?</p>
        : <label className="civic-field">Reason<textarea rows={3} value={reason} minLength={3} maxLength={500} required onChange={event => setReason(event.target.value)} /></label>}
      {error && <p className="civic-error" role="alert">{error}</p>}
      <div className="participation-actions">
        {action.mode === 'moderate' ? <>
          <CivicButton type="submit" value="dismiss" disabled={busy}>Dismiss flag</CivicButton>
          <CivicButton type="submit" value="remove" disabled={busy} variant="navy">Remove content</CivicButton>
        </> : <CivicButton type="submit" disabled={busy} variant="navy">{action.mode === 'delete' ? 'Delete' : 'Send report'}</CivicButton>}
      </div>
    </form>
  </CivicDialog>;
}

function Thread({ post, user, requireUser, refreshPost, onAction }) {
  const path = `${postPath(post.post_id)}/comments?limit=20`;
  const thread = useCivicPages(path, 'comments', { cursor: true, viewer: user?.user_id || '' });
  const [reply, setReply] = useState(null);
  const [edit, setEdit] = useState(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event) {
    event.preventDefault();
    requireUser(async () => {
      setBusy(true);
      setError('');
      try {
        if (edit) {
          const row = await api(`/community/comments/${encodeURIComponent(edit.comment_id)}`, jsonRequest('PATCH', { message }));
          thread.replace(item => item.comment_id === row.comment_id, row);
        } else {
          await api(path.split('?')[0], jsonRequest('POST', { message, parent_id: reply?.comment_id || null }));
          thread.retry();
          await refreshPost();
        }
        setMessage('');
        setEdit(null);
        setReply(null);
      } catch (error) { setError(error.message); }
      finally { setBusy(false); }
    });
  }

  const byId = new Map(thread.items.map(item => [item.comment_id, item]));
  return <section className="community-thread" aria-label="Comments">
    {[...thread.items].reverse().map(row => <article key={row.comment_id} className="community-comment" data-reply={Boolean(row.parent_id)}>
      <UserAvatar name={row.author_name} />
      <div><strong>{row.author_name || 'Community member'}</strong> <small>{localDateTime(row.created_at)}</small>
        {row.parent_id && <small className="community-reply-label">{byId.has(row.parent_id) ? `Reply to ${byId.get(row.parent_id).author_name}` : 'Reply to an earlier comment'}</small>}
        <p>{row.message}</p>
        <div className="community-comment-actions">
          <button onClick={() => requireUser(() => { setReply(row); setEdit(null); })}>Reply</button>
          {row.owned ? <>
            <button onClick={() => { setEdit(row); setReply(null); setMessage(row.message); }}>Edit</button>
            <button onClick={() => onAction({ type: 'comments', id: row.comment_id, mode: 'delete',
              complete: () => { thread.retry(); refreshPost(); } })}>Delete</button>
          </> : <button onClick={() => requireUser(() => onAction({ type: 'comments', id: row.comment_id, mode: 'report' }))}>Report comment</button>}
        </div>
      </div>
    </article>)}
    <PageFeedback resource={thread} empty="No comments yet." />
    {user ? <form className="participation-form community-comment-form" onSubmit={submit}>
      {(reply || edit) && <div className="participation-actions"><span>{reply ? `Replying to ${reply.author_name}` : 'Editing your comment'}</span>
        <button type="button" onClick={() => { setReply(null); setEdit(null); setMessage(''); }}>Cancel</button></div>}
      <label className="civic-field">{edit ? 'Edit comment' : reply ? 'Write a reply' : 'Write a comment'}
        <textarea rows={2} value={message} required minLength={2} maxLength={2000} onChange={event => setMessage(event.target.value)} />
      </label>
      {error && <p role="alert" className="civic-error">{error}</p>}
      <CivicButton type="submit" variant="navy" disabled={busy}>{edit ? 'Save comment' : reply ? 'Post reply' : 'Post comment'}</CivicButton>
    </form> : <CivicButton onClick={() => requireUser()}>Sign in to comment</CivicButton>}
  </section>;
}

function CommunityPost({ post, user, cities, requireUser, onPostLink, onTrack, onAction, onEdit, replace }) {
  const [threadOpen, setThreadOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const path = postPath(post.post_id);
  const liked = post.viewer?.reactions?.includes('support');
  const saved = post.viewer?.saved;
  const city = cities.find(city => city.city_id === post.city_id)?.name;
  const place = [post.neighborhood, city].filter(Boolean).join(', ') || post.area;
  const refresh = async () => replace(await api(path));
  async function toggle(kind) {
    requireUser(async () => {
      if (busy) return;
      setBusy(true);
      setNotice('');
      try {
        if (kind === 'like') {
          await api(liked ? `${path}/reactions/support` : `${path}/reactions`,
            liked ? { method: 'DELETE' } : jsonRequest('POST', { reaction: 'support' }));
        } else await api(`${path}/save`, { method: saved ? 'DELETE' : 'POST' });
        await refresh();
      } catch (error) { setNotice(error.message); }
      finally { setBusy(false); }
    });
  }

  return <article className="community-post">
    <div className="community-byline">
      <UserAvatar name={post.author_name} official={post.official} />
      <div><strong>{post.author_name || 'Community member'}</strong>
        {post.official && <span className="participation-verified" aria-label="Verified authority"><Icon name="badge-check" />Official</span>}
        <div className="participation-muted">{[topics[post.category], localDateTime(post.created_at), place].filter(Boolean).join(' · ')}</div>
      </div>
      <details className="community-menu">
        <summary role="button" aria-label="Post actions"><Icon name="ellipsis" /></summary>
        <div onClick={event => event.currentTarget.closest('details').open = false}>
          {post.viewer?.owned ? <>
            <button onClick={() => onEdit(post)}><Icon name="pencil" />Edit post</button>
            <button onClick={() => onAction({ type: 'posts', id: post.post_id, mode: 'delete', complete: () => replace(null) })}><Icon name="trash-2" />Delete post</button>
          </> : <button onClick={() => requireUser(() => onAction({ type: 'posts', id: post.post_id, mode: 'report' }))}><Icon name="flag" />Report post</button>}
        </div>
      </details>
    </div>
    <h2><a href={postLink(post.post_id)} onClick={event => { if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) { event.preventDefault(); onPostLink(post.post_id); } }}>{post.topic || 'Community post'}</a></h2>
    <p className="community-post-text">{post.message}</p>
    {post.verified_resolution && <><p className="participation-verified"><Icon name="badge-check" />Verified resolution</p>
      <EvidencePair before={post.resolution_evidence?.before} after={post.resolution_evidence?.after} /></>}
    {post.media?.length > 0 && <div className="community-post-media" data-paired={post.media.length > 1}>
      {post.media.map((url, index) => <CivicPhoto key={url} src={url} alt={`Photo ${index + 1} from this post`}
        fallback={<p>Post photo unavailable</p>} />)}
    </div>}
    {post.complaint_id && <button className="participation-link" onClick={() => onTrack(post.complaint_id)}>Track {post.complaint_id} <Icon name="arrow-right" /></button>}
    <div className="community-post-actions">
      <button aria-label="Like post" aria-pressed={Boolean(liked)} onClick={() => toggle('like')} disabled={busy}><Icon name="heart" /><span>{post.reactions?.support || 0}</span></button>
      <button aria-label="Comments" aria-expanded={threadOpen} onClick={() => setThreadOpen(value => !value)}><Icon name="message-circle" /><span>{post.comment_count || 0}</span></button>
      <button aria-label="Share post" onClick={async () => {
        try { setNotice(await sharePost(post.post_id)); } catch { setNotice('Open the post title and copy its address to share.'); }
      }}><Icon name="share" /></button>
      <button aria-label="Save post" aria-pressed={Boolean(saved)} onClick={() => toggle('save')} disabled={busy}><Icon name="bookmark" /></button>
    </div>
    {post.upvotes > 0 && <p className="participation-muted">{post.upvotes} {post.upvotes === 1 ? 'earlier vote' : 'earlier votes'}</p>}
    {notice && <p className="participation-message" role="status">{notice}</p>}
    {threadOpen && <Thread post={post} user={user} requireUser={requireUser} refreshPost={refresh} onAction={onAction} />}
  </article>;
}

export default function Community({ location, user, onSignIn, postId, onPostLink, onTrack, onEscrow, workspace }) {
  const [filter, setFilter] = useState(workspace ? 'official' : 'latest');
  const [editor, setEditor] = useState(null);
  const [action, setAction] = useState(null);
  const [notice, setNotice] = useState('');
  const [moderating, setModerating] = useState(false);
  const [neighborhood, setNeighborhood] = useState('');
  const viewer = user?.user_id || '';
  const mayPost = user?.permissions?.some(permission => ['community:publish', 'community:official'].includes(permission));
  const requireUser = callback => user ? callback?.() : onSignIn(callback);
  const cities = location.catalog.cities;
  const parameters = { limit: '12', interactions: 'true' };
  if (filter === 'mine') parameters.mine = 'true';
  if (filter === 'official') parameters.official = 'true';
  if (filter === 'discussion' || filter === 'initiative') parameters.kind = filter;
  if (filter === 'nearby' && location.city?.neighborhoods?.includes(neighborhood)) parameters.neighborhood = neighborhood;
  const feedPath = postId ? postPath(postId) : filter === 'saved' ? '/community/saved?limit=12&interactions=true'
    : filter === 'nearby' && !location.cityId ? '' : scopedPath('/community/posts', location.cityId, parameters);
  const feed = useCivicPages(feedPath, 'posts', { cursor: !postId && filter !== 'saved', single: Boolean(postId), viewer });
  const side = useCivicPages(!postId && location.cityId ? scopedPath('/community/posts', location.cityId, { limit: '24' }) : '', 'posts');
  const queue = useCivicPages(moderating && user?.permissions?.includes('community:moderate') ? '/community/moderation/queue?limit=20' : '', 'reports', { viewer });
  const localGroups = [
    ['Local discussions', side.items.filter(row => ['discussion', 'suggestion'].includes(row.category))],
    ['Official updates', side.items.filter(row => row.official)],
    ['Community initiatives', side.items.filter(row => ['initiative', 'cleanup'].includes(row.category))],
  ];
  const selectFilter = name => { setFilter(name); if (postId) onPostLink(''); };
  const publish = () => requireUser(() => setEditor({}));
  const feedOptions = <>
    {filters.map(([key, label, icon]) => <button key={key} aria-pressed={!postId && filter === key} onClick={() => selectFilter(key)}><Icon name={icon} />{label}</button>)}
    {user && <><button aria-pressed={!postId && filter === 'mine'} onClick={() => selectFilter('mine')}><Icon name="file-text" />My posts</button>
      <button aria-pressed={!postId && filter === 'saved'} onClick={() => selectFilter('saved')}><Icon name="bookmark" />Saved posts</button></>}
  </>;

  return <div className={`participation-layout community-layout${workspace ? ' operations-community' : ''}`}>
    <aside className="participation-rail">
      <nav aria-label="Community feed navigation">{feedOptions}</nav>
      {user?.permissions?.includes('community:moderate') && <button onClick={() => setModerating(true)}><Icon name="shield-check" />Moderation queue</button>}
      {user?.permissions?.includes('escrow:apply') && <button onClick={onEscrow}><Icon name="hand-coins" />Youth Escrow</button>}
    </aside>
    <section className="participation-core">
      <div className="participation-heading">
        <div>{!workspace && <h1>Community</h1>}<p>{location.city ? `People and authorities working for a better ${location.city.name}.` : 'Local conversations, official updates and civic initiatives.'}</p></div>
        {(!user || mayPost) && <CivicButton className="report-primary" onClick={publish}><Icon name="plus" />Create post</CivicButton>}
      </div>
      <nav className="participation-tabs community-filters" aria-label="Feed filters">{feedOptions}</nav>
      <div className="participation-filter-row">
        {postId ? <CivicButton onClick={() => onPostLink('')}>Back to feed</CivicButton>
          : <CitySelect cities={cities} value={location.cityId} onChange={location.choose} />}
        {!postId && filter === 'nearby' && location.city?.neighborhoods?.length > 0 &&
          <label className="civic-field">Neighborhood<select aria-label="Neighborhood" value={location.city.neighborhoods.includes(neighborhood) ? neighborhood : ''}
            onChange={event => setNeighborhood(event.target.value)}><option value="">All neighborhoods</option>
            {location.city.neighborhoods.map(name => <option key={name}>{name}</option>)}</select></label>}
        {user?.permissions?.includes('community:moderate') && <CivicButton className="participation-mobile-only" onClick={() => setModerating(true)}>Moderation queue</CivicButton>}
      </div>
      {!postId && mayPost && <button className="community-composer" onClick={publish}>
        <UserAvatar name={user.name} official={user.permissions.includes('community:official')} />
        <span>{user.permissions.includes('community:official') ? 'Share an official update…' : 'Share a civic update…'}</span>
        <Icon name="camera" />
      </button>}
      {notice && <p className="participation-message" role="status">{notice}</p>}
      <div className="community-feed">
        {feed.items.map(post => <CommunityPost key={post.post_id} post={post} user={user} cities={cities} requireUser={requireUser}
          onAction={setAction} onTrack={onTrack} onPostLink={onPostLink} onEdit={setEditor}
          replace={updated => {
            feed.replace(row => row.post_id === post.post_id, filter === 'saved' && !updated?.viewer?.saved ? null : updated);
            if (!updated) side.retry();
          }} />)}
      </div>
      <PageFeedback resource={feed} empty={filter === 'nearby' && !location.cityId ? 'Choose a city to see nearby posts.' : 'No posts to show here yet.'} />
    </section>
    <aside className="community-side" aria-label="Local community highlights">
      {localGroups.map(([title, posts]) => posts.length > 0 && <section key={title}>
        <h2>{title}</h2>
        {posts.slice(0, 3).map(post => <a key={post.post_id} href={postLink(post.post_id)} onClick={event => {
          if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) { event.preventDefault(); onPostLink(post.post_id); }
        }}><span>{post.topic}</span><Icon name="arrow-right" /></a>)}
      </section>)}
    </aside>
    {editor && mayPost && <PostEditor post={editor.post_id ? editor : null} user={user} location={location} onClose={() => setEditor(null)} onSaved={post => {
      setEditor(null);
      if (editor.post_id && post) feed.replace(row => row.post_id === post.post_id, post);
      else { setFilter(workspace ? 'mine' : 'latest'); feed.retry(); }
      side.retry();
      setNotice(editor.post_id ? 'Post updated.' : 'Post published.');
      if (!workspace && !editor.post_id && post) onPostLink(post.post_id);
    }} />}
    {moderating && !action && <CivicDialog title="Moderation queue" onClose={() => setModerating(false)}>
      <ul className="community-moderation">{queue.items.map(flag => <li key={flag.key}><div><strong>{flag.target_type === 'posts' ? 'Post' : 'Comment'} · {flag.target_id}</strong>
        <p>{flag.reason}</p></div><CivicButton onClick={() => setAction({ mode: 'moderate', type: flag.target_type, id: flag.target_id })}>Review</CivicButton></li>)}</ul>
      <PageFeedback resource={queue} empty="No flags awaiting review." />
    </CivicDialog>}
    {action && <ContentAction action={action} onClose={() => setAction(null)} onComplete={outcome => {
      action.complete?.();
      setAction(null);
      if (action.mode === 'moderate') { queue.retry(); feed.retry(); side.retry(); }
      setNotice(action.mode === 'report' ? 'Report sent for moderation.' : action.mode === 'delete' ? 'Content deleted.' : outcome === 'remove' ? 'Content removed.' : 'Flag dismissed.');
    }} />}
  </div>;
}
