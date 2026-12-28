// Published page: GET /api/published and /:id (membership by the report engine's Completed rule,
// access, filters and paging in the database, detail and final-asset privacy, no contact details), the
// shared toEmbed rules, the frame-src policy in every config, and the site-root posting rule.
// Disposable test DB, synthetic people and pieces.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import mongoose from 'mongoose';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import {
  FRAME_SRC_HOSTS,
  FRAME_SRC_POLICY,
  WEB_CSP_POLICY,
  SITE_ROOT_URL_ERROR,
  embedPreviewText,
  livePlatformOf,
  youtubeThumbnailUrl,
  isLivePostUrl,
  isTrustedEmbedUrl,
  livePostUrlError,
  toEmbed,
} from '@mmp/shared';
import { app } from '../src/server.js';
import { env } from '../src/config/env.js';
import { connectDB } from '../src/config/db.js';
import { Person } from '../src/modules/people/model.js';
import { ContentPiece } from '../src/modules/calendar/contentPiece.model.js';
import { WorkItem } from '../src/modules/workItems/model.js';
import { ActivityEvent } from '../src/modules/activity/model.js';
import { Notification } from '../src/modules/notifications/model.js';
import { Submission } from '../src/modules/submissions/model.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../../..');
const EMAIL = /@pub-page-test\.com$/;
const TAG = 'PUBT';
const MONTH = '2034-03';

describe('toEmbed: official public embeds only', () => {
  const ok = (url, kind, embedUrl, aspect) => {
    const e = toEmbed(url);
    expect(e.kind, url).toBe(kind);
    expect(e.embedUrl, url).toBe(embedUrl);
    if (aspect) expect(e.aspect, url).toBe(aspect);
    expect(isTrustedEmbedUrl(e.embedUrl), url).toBe(true);
  };

  it('Instagram /p/, /reel/, /reels/, /tv/ (also under a username, with a query)', () => {
    ok('https://www.instagram.com/p/C8xYz12AbCd/', 'instagram_post', 'https://www.instagram.com/p/C8xYz12AbCd/embed', '4:5');
    ok('https://instagram.com/reel/C8xYz12AbCd', 'instagram_reel', 'https://www.instagram.com/reel/C8xYz12AbCd/embed', '9:16');
    ok('https://www.instagram.com/reels/C8xYz12AbCd/?igsh=abc', 'instagram_reel', 'https://www.instagram.com/reel/C8xYz12AbCd/embed', '9:16');
    ok('https://www.instagram.com/tv/C8xYz12AbCd/', 'instagram_reel', 'https://www.instagram.com/tv/C8xYz12AbCd/embed', '9:16');
    ok('https://www.instagram.com/haca.official/p/C8xYz12AbCd/', 'instagram_post', 'https://www.instagram.com/p/C8xYz12AbCd/embed');
  });

  it('YouTube watch, shorts, embed, live and youtu.be, always on youtube-nocookie', () => {
    const E = 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ';
    ok('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10s', 'youtube', E, '16:9');
    ok('https://m.youtube.com/watch?v=dQw4w9WgXcQ', 'youtube', E);
    ok('https://youtube.com/shorts/dQw4w9WgXcQ?feature=share', 'youtube_short', E, '9:16');
    ok('https://youtu.be/dQw4w9WgXcQ?si=x', 'youtube', E);
    ok('https://www.youtube.com/embed/dQw4w9WgXcQ', 'youtube', E);
    ok('https://www.youtube.com/live/dQw4w9WgXcQ', 'youtube', E);
    expect(toEmbed('https://www.youtube.com/watch?v=short').kind).toBe('link');
    expect(toEmbed('https://www.youtube.com/@haca').kind).toBe('link');
  });

  it('Facebook videos, reels and posts through the official plugin URLs', () => {
    const v = (p) => `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(`https://www.facebook.com${p}`)}&show_text=false`;
    const p = (x) => `https://www.facebook.com/plugins/post.php?href=${encodeURIComponent(`https://www.facebook.com${x}`)}&show_text=false`;
    ok('https://www.facebook.com/haca/videos/1234567890/', 'facebook_video', v('/haca/videos/1234567890/'), '16:9');
    ok('https://m.facebook.com/watch?v=1234567890', 'facebook_video', v('/watch?v=1234567890'));
    ok('https://www.facebook.com/reel/1234567890', 'facebook_reel', v('/reel/1234567890'), '9:16');
    ok('https://www.facebook.com/haca/posts/pfbid02abcDEF', 'facebook_post', p('/haca/posts/pfbid02abcDEF'), '1:1');
    ok('https://www.facebook.com/permalink.php?story_fbid=123&id=456', 'facebook_post', p('/permalink.php?story_fbid=123&id=456'));
    expect(toEmbed('https://www.facebook.com/haca').kind).toBe('link');
  });

  it('LinkedIn posts with an activity, share or ugcPost id', () => {
    ok('https://www.linkedin.com/posts/haca_launch-activity-7123456789012345678-AbCd', 'linkedin', 'https://www.linkedin.com/embed/feed/update/urn:li:activity:7123456789012345678', '4:5');
    ok('https://www.linkedin.com/feed/update/urn:li:share:7123456789012345678/', 'linkedin', 'https://www.linkedin.com/embed/feed/update/urn:li:share:7123456789012345678');
    ok('https://linkedin.com/feed/update/urn%3Ali%3AugcPost%3A7123456789012345678', 'linkedin', 'https://www.linkedin.com/embed/feed/update/urn:li:ugcPost:7123456789012345678');
    expect(toEmbed('https://www.linkedin.com/company/haca').kind).toBe('link');
  });

  it('Google Drive files play through /preview; folders and other Drive pages stay links', () => {
    const E = 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/preview';
    ok('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view?usp=sharing', 'drive', E);
    ok('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp', 'drive', E);
    ok('https://drive.google.com/open?id=1AbCdEfGhIjKlMnOp', 'drive', E);
    for (const url of [
      'https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOp',
      'https://drive.google.com/drive/u/0/folders/1AbCdEfGhIjKlMnOp',
      'https://drive.google.com/',
      'https://drive.google.com/open?id=short',
      'https://docs.google.com/document/d/1AbCdEfGhIjKlMnOp/edit',
      'https://drive.google.com.evil.com/file/d/1AbCdEfGhIjKlMnOp/view',
    ]) {
      expect(toEmbed(url).kind, url).toBe('link');
    }
    expect(embedPreviewText('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view')).toBe('Google Drive file detected');
  });

  it('everything else is a link: other hosts, http, javascript:, credentials, ports and look-alikes', () => {
    for (const url of [
      'https://x.com/haca/status/1',
      'https://drive.google.com/file/d/abc/view',
      'http://www.instagram.com/reel/C8xYz12AbCd/',
      'javascript:alert(1)',
      'data:text/html,<script>1</script>',
      'https://instagram.com.evil.com/reel/C8xYz12AbCd/',
      'https://evil.com/www.instagram.com/reel/C8xYz12AbCd/',
      'https://notinstagram.com/reel/C8xYz12AbCd/',
      'https://www.youtube.com.evil.com/watch?v=dQw4w9WgXcQ',
      'https://user:pw@www.instagram.com/reel/C8xYz12AbCd/',
      'https://www.instagram.com:8443/reel/C8xYz12AbCd/',
      'https://www.instagram.com/',
      'https://www.instagram.com/reel/bad"code/',
      '',
      null,
      42,
    ]) {
      const e = toEmbed(url);
      expect(e.kind, String(url)).toBe('link');
      expect(e.embedUrl, String(url)).toBeUndefined();
    }
  });

  it('only embed URLs of the produced shapes are trusted for framing', () => {
    for (const url of [
      'https://www.instagram.com/reel/C8xYz12AbCd/',
      'https://www.youtube.com/embed/dQw4w9WgXcQ',
      'https://evil.com/embed/dQw4w9WgXcQ',
      'https://www.facebook.com/plugins/video.php?href=https%3A%2F%2Fevil.com%2Fx&show_text=false',
      'javascript:alert(1)',
      undefined,
    ]) {
      expect(isTrustedEmbedUrl(url), String(url)).toBe(false);
    }
  });

  it('the posting preview line', () => {
    expect(embedPreviewText('https://www.instagram.com/reel/C8xYz12AbCd/')).toBe('Instagram reel detected');
    expect(embedPreviewText('https://youtube.com/shorts/dQw4w9WgXcQ')).toBe('YouTube Short detected');
    expect(embedPreviewText('https://x.com/haca/status/1')).toBe('Will show as a link');
  });
});

describe('frame-src policy: one allowlist in every config', () => {
  it('covers the four embed hosts and the hosts the Review Studio viewer already frames', () => {
    for (const h of ['https://drive.google.com', 'https://www.instagram.com', 'https://www.youtube-nocookie.com', 'https://www.facebook.com', 'https://www.linkedin.com', 'https://www.youtube.com', 'https://www.figma.com']) {
      expect(FRAME_SRC_HOSTS).toContain(h);
    }
    expect(FRAME_SRC_POLICY.startsWith("frame-src 'self' ")).toBe(true);
  });

  it('vercel.json sends it on every route; Vite and helmet use the shared list', () => {
    const vercel = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
    const csp = vercel.headers.find((h) => h.source === '/(.*)')?.headers.find((x) => x.key === 'Content-Security-Policy');
    // The frame list plus where files come from (Bunny storage: the CDN host in img/media/connect-src).
    expect(csp?.value).toBe(WEB_CSP_POLICY);
    expect(WEB_CSP_POLICY.startsWith(`${FRAME_SRC_POLICY}; `)).toBe(true);
    for (const d of ['img-src', 'media-src', 'connect-src']) expect(WEB_CSP_POLICY).toMatch(new RegExp(`${d} [^;]*https://\\*\\.b-cdn\\.net`));
    const vite = fs.readFileSync(path.join(ROOT, 'apps/web/vite.config.ts'), 'utf8');
    expect(vite).toMatch(/webContentSecurityPolicy\(/);
    expect(vite).toMatch(/server:\s*\{[^}]*headers: securityHeaders/);
    const server = fs.readFileSync(path.join(ROOT, 'apps/api/src/server.js'), 'utf8');
    expect(server).toMatch(/frameSrc: \["'self'", \.\.\.FRAME_SRC_HOSTS\]/);
  });
});

describe('Published page API and the site-root rule', () => {
  const P = {};
  const tokens = {};
  const ids = {};
  const make = (u) => jwt.sign({ userId: u._id.toString(), email: u.email, role: u.role }, env.JWT_SECRET, { expiresIn: '1h' });
  const as = (who) => ({
    get: (url, q) => request(app).get(url).query(q || {}).set('Authorization', `Bearer ${tokens[who]}`),
    post: (url, body) => request(app).post(url).set('Authorization', `Bearer ${tokens[who]}`).send(body),
    patch: (url, body) => request(app).patch(url).set('Authorization', `Bearer ${tokens[who]}`).send(body),
  });
  const dept = new mongoose.Types.ObjectId();
  const istDay = (ymd, hh = '10:00') => new Date(`${ymd}T${hh}:00+05:30`);

  /**
   * A piece and its steps. Each step: [stageKey, owner, status = 'Approved', output, extra]. A
   * finished non-Post step is approved on `approvedOn` (IST day) unless extra says otherwise.
   */
  async function piece(key, { topic, type = 'Reel', calendar = 'sm', publishedAt = null, postingDate = null, liveUrl = '', flags = {}, steps = [], postStep = null, prefix = TAG, approvedOn = `${MONTH}-15` }) {
    const p = await ContentPiece.create({
      planId: new mongoose.Types.ObjectId(),
      topic: `${prefix} ${topic}`,
      contentType: type,
      pipeline: type === 'Reel' ? 'reel_a' : 'design',
      postingDate: postingDate || publishedAt || istDay(`${MONTH}-20`),
      status: 'In Progress',
      calendar: calendar || 'sm',
      publishedAt,
      liveUrl,
      needsScript: false,
      needsShoot: false,
      needsContent: true,
      ...flags,
    });
    // Older pieces saved without a calendar (the field had no value then).
    if (!calendar) await ContentPiece.collection.updateOne({ _id: p._id }, { $unset: { calendar: '' } });
    ids[key] = String(p._id);
    let order = 1;
    for (const [stageKey, owner, status = 'Approved', output, extra = {}] of steps) {
      const w = await WorkItem.create({
        title: `${TAG} ${topic} ${stageKey}`,
        workType: type,
        stageKey,
        stageOrder: order++,
        status,
        isLocked: false,
        reviewRequired: stageKey !== 'Post',
        contentPieceId: p._id,
        departmentId: dept,
        ownerId: P[owner]._id,
        deadline: istDay(`${MONTH}-25`),
        calendar: calendar || 'sm',
        ...(stageKey !== 'Post' && status === 'Approved' ? { approvedAt: istDay(approvedOn) } : {}),
        ...(stageKey === 'Post' && postStep ? postStep : {}),
        ...extra,
      });
      if (output) {
        await Submission.create({ workItemId: w._id, stageKey, version: 1, kind: 'link', status: 'approved', submittedById: P[owner]._id, submittedAt: new Date(), linkUrl: output });
      }
    }
    return p;
  }

  const cleanup = async () => {
    const people = (await Person.find({ email: EMAIL }).select('_id').lean()).map((p) => p._id);
    const pieces = (await ContentPiece.find({ topic: /^PUB[TF] / }).select('_id').lean()).map((p) => p._id);
    const steps = (await WorkItem.find({ contentPieceId: { $in: pieces } }).select('_id').lean()).map((w) => w._id);
    await ActivityEvent.deleteMany({ entityId: { $in: [...steps, ...steps.map(String), ...pieces, ...pieces.map(String)] } });
    await Notification.deleteMany({ recipient: { $in: people } });
    await Submission.deleteMany({ workItemId: { $in: steps } });
    await WorkItem.deleteMany({ _id: { $in: steps } });
    await ContentPiece.deleteMany({ _id: { $in: pieces } });
    await Person.deleteMany({ email: EMAIL });
  };

  beforeAll(async () => {
    await connectDB();
    await cleanup();
    for (const [key, role] of [
      ['admin', 'admin'],
      ['creativeHead', 'creative_head'],
      ['productionHead', 'production_head'],
      ['creativeLead', 'creative_lead'],
      ['growthLead', 'growth_lead'],
      ['sm', 'sm_manager'],
      ['editorA', 'executive'],
      ['designerB', 'executive'],
      ['nobody', 'executive'],
    ]) {
      P[key] = await Person.create({ name: `${TAG} ${key}`, email: `${key}@pub-page-test.com`, phone: '+15550004444', role, status: 'active' });
      tokens[key] = make(P[key]);
    }
    // ── Posted in 2034-03 (a live Post step that is Published) ──
    await piece('reel', {
      topic: 'Campus reel',
      flags: { needsScript: true, needsShoot: true },
      publishedAt: istDay(`${MONTH}-10`),
      postingDate: istDay(`${MONTH}-20`),
      liveUrl: 'https://www.instagram.com/reel/C8xYz12AbCd/',
      steps: [['Script', 'editorA'], ['Shoot', 'editorA'], ['Edit', 'editorA'], ['Post', 'sm', 'Published']],
      postStep: { postCaption: 'Winter on campus', postHashtags: '#haca #campus' },
    });
    await piece('short', {
      topic: 'Offer short',
      calendar: 'ads',
      publishedAt: istDay(`${MONTH}-12`),
      liveUrl: 'https://youtube.com/shorts/dQw4w9WgXcQ',
      steps: [['Edit', 'designerB'], ['Post', 'sm', 'Published']],
    });
    // Posted only through its Post step (no publishedAt on the piece).
    await piece('stepOnly', {
      topic: 'Step only post',
      type: 'Static Post',
      steps: [['Content', 'editorA'], ['Design', 'designerB', 'In Progress'], ['Post', 'sm', 'Published']],
      postStep: { postedAt: istDay(`${MONTH}-05`), publishedUrl: 'https://example.org/haca/post-1' },
    });
    // Posted 31 March 23:30 IST (18:00 UTC): March in IST, not April.
    await piece('lateNight', {
      topic: 'Late night post',
      type: 'Static Post',
      flags: { needsContent: false },
      publishedAt: new Date('2034-03-31T18:00:00Z'),
      liveUrl: 'https://www.linkedin.com/posts/haca_launch-activity-7123456789012345678-AbCd',
      steps: [['Design', 'designerB'], ['Post', 'sm', 'Published']],
    });
    // Planned for 1 March, posted on 8 March: late.
    await piece('latePost', {
      topic: 'Late post',
      type: 'Static Post',
      calendar: 'sales',
      postingDate: istDay(`${MONTH}-01`),
      liveUrl: 'https://www.facebook.com/haca/posts/pfbid02abcDEF',
      steps: [['Design', 'designerB'], ['Post', 'sm', 'Published']],
      postStep: { postedAt: istDay(`${MONTH}-08`) },
    });
    // Not posted: a publishedAt with the Post step still open, and one with nothing.
    await piece('publishedAtOnly', { topic: 'Post step open', type: 'Static Post', publishedAt: istDay(`${MONTH}-11`), steps: [['Design', 'designerB'], ['Post', 'sm', 'In Progress']] });
    await piece('draft', { topic: 'Not posted', steps: [['Edit', 'editorA', 'In Progress'], ['Post', 'sm', 'Not Started']] });
    // April.
    await piece('april', { topic: 'April post', type: 'Static Post', liveUrl: 'https://x.com/haca/status/1', steps: [['Design', 'editorA'], ['Post', 'sm', 'Published']], postStep: { postedAt: istDay('2034-04-02') } });

    // ── Handed over in 2034-03 (no live Post step; the last live step is finished) ──
    await piece('poster', {
      topic: 'Admissions poster',
      type: 'Poster',
      postingDate: istDay(`${MONTH}-08`),
      steps: [['Content', 'editorA', 'Approved', null, { approvedAt: istDay(`${MONTH}-02`) }], ['Design', 'designerB', 'Approved', 'https://drive.google.com/file/d/1PosterFinalAbCdEf/view']],
      approvedOn: `${MONTH}-09`,
    });
    await piece('brochure', { topic: 'Course brochure', type: 'Brochure', calendar: null, steps: [['Design', 'designerB']], approvedOn: `${MONTH}-18` });
    // A reel whose Post step was skipped: no live Post step, so handed over when Edit is approved.
    await piece('skippedPost', { topic: 'Skipped post reel', steps: [['Edit', 'editorA'], ['Post', 'sm', 'Not Started', null, { isSkipped: true }]], approvedOn: `${MONTH}-14` });
    // Not handed over: the last live step is still open (an earlier one is finished).
    await piece('posterOpen', { topic: 'Open poster', type: 'Poster', steps: [['Content', 'editorA'], ['Design', 'designerB', 'In Progress']] });
  }, 60000);
  afterAll(cleanup, 60000);

  const list = async (who, q = {}) => {
    const res = await as(who).get('/api/published', { month: MONTH, ...q });
    expect(res.status, who).toBe(200);
    return res.body.data;
  };
  const detail = async (who, key, status = 200) => {
    const res = await as(who).get(`/api/published/${ids[key]}`);
    expect(res.status, `${who} ${key}`).toBe(status);
    return res.body.data;
  };
  const titles = (data) => data.items.map((i) => i.title.replace(`${TAG} `, ''));
  const POSTED = ['Late night post', 'Offer short', 'Campus reel', 'Late post', 'Step only post'];
  const HANDED = ['Course brochure', 'Skipped post reel', 'Admissions poster'];

  describe('Membership: the report engine Completed rule', () => {
    it('posted: a live Post step that is Published, newest first (IST month); an open Post step is not posted', async () => {
      for (const who of ['admin', 'creativeHead', 'productionHead', 'creativeLead', 'growthLead', 'sm']) {
        const data = await list(who, { q: TAG });
        expect(titles(data), who).toEqual(POSTED);
        expect(data.total).toBe(5);
        expect(data.tab).toBe('posted');
      }
    });

    it('handed over: no live Post step and the last live step finished; dated by its approval (IST)', async () => {
      const data = await list('admin', { q: TAG, tab: 'handed_over' });
      expect(titles(data)).toEqual(HANDED);
      const poster = data.items.find((i) => i.title.endsWith('Admissions poster'));
      expect(new Date(poster.date).toISOString()).toBe(istDay(`${MONTH}-09`).toISOString());
      expect(poster).toMatchObject({ type: 'Poster', typeLabel: 'Print Poster', liveUrl: '', platform: null, thumbnailUrl: null, canEditLiveLink: false });
    });

    it('non-postable completed work appears only in Handed over, never in Posted', async () => {
      const posted = await list('admin', { month: 'all', q: TAG });
      const handed = await list('admin', { month: 'all', q: TAG, tab: 'handed_over' });
      expect(titles(posted)).not.toContain('Admissions poster');
      expect(titles(posted)).not.toContain('Course brochure');
      expect(titles(handed)).not.toContain('Campus reel');
      expect(titles(posted).filter((t) => titles(handed).includes(t))).toEqual([]);
      expect(titles(handed)).not.toContain('Open poster');
    });

    it('posted date: the Post step postedAt, else the piece publishedAt; 23:30 IST on the 31st stays in March', async () => {
      const items = Object.fromEntries((await list('admin', { q: TAG })).items.map((i) => [i.title.replace(`${TAG} `, ''), i]));
      expect(new Date(items['Campus reel'].date).toISOString()).toBe(istDay(`${MONTH}-10`).toISOString());
      expect(new Date(items['Step only post'].date).toISOString()).toBe(istDay(`${MONTH}-05`).toISOString());
      expect(new Date(items['Late night post'].date).toISOString()).toBe('2034-03-31T18:00:00.000Z');
      expect(titles(await list('admin', { month: '2034-04', q: TAG }))).toEqual(['April post']);
    });

    it('on time by the engine rule: the IST day on or before the planned publish date', async () => {
      const onTime = Object.fromEntries((await list('admin', { q: TAG })).items.map((i) => [i.title.replace(`${TAG} `, ''), i.onTime]));
      expect(onTime).toEqual({ 'Late night post': true, 'Offer short': true, 'Campus reel': true, 'Late post': false, 'Step only post': true });
      const handed = Object.fromEntries((await list('admin', { q: TAG, tab: 'handed_over' })).items.map((i) => [i.title.replace(`${TAG} `, ''), [i.onTime, i.plannedDate]]));
      expect(handed['Admissions poster']).toEqual([false, `${MONTH}-08`]);
      expect(handed['Course brochure']).toEqual([true, `${MONTH}-20`]);
    });
  });

  describe('Card fields', () => {
    it('id, title, type and label, calendar and name, date, live link, platform, thumbnail and edit flag', async () => {
      const [item] = (await list('sm', { q: 'Campus reel' })).items;
      expect(item).toEqual({
        id: ids.reel,
        title: `${TAG} Campus reel`,
        type: 'Reel',
        typeLabel: 'Reel',
        calendar: 'sm',
        calendarName: 'SM Calendar',
        date: istDay(`${MONTH}-10`).toISOString(),
        plannedDate: `${MONTH}-20`,
        onTime: true,
        liveUrl: 'https://www.instagram.com/reel/C8xYz12AbCd/',
        platform: 'instagram',
        thumbnailUrl: null,
        coverUrl: null,
        postedBy: { name: `${TAG} sm`, avatarUrl: null },
        canEditLiveLink: true,
        workId: expect.any(String),
      });
      expect((await list('creativeLead', { q: 'Campus reel' })).items[0].canEditLiveLink).toBe(false);
      expect((await list('admin', { q: 'Campus reel' })).items[0].canEditLiveLink).toBe(true);
    });

    it('platform per link kind; a YouTube thumbnail only for YouTube', async () => {
      const items = Object.fromEntries((await list('admin', { q: TAG })).items.map((i) => [i.title.replace(`${TAG} `, ''), [i.platform, i.thumbnailUrl]]));
      expect(items).toEqual({
        'Late night post': ['linkedin', null],
        'Offer short': ['youtube', 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg'],
        'Campus reel': ['instagram', null],
        'Late post': ['facebook', null],
        'Step only post': ['other', null],
      });
      expect((await list('admin', { month: '2034-04', q: TAG })).items[0].platform).toBe('x');
    });

    it('the shared platform and thumbnail rules', () => {
      expect(livePlatformOf('https://www.instagram.com/stories/haca/123/')).toBe('instagram');
      expect(livePlatformOf('https://youtu.be/dQw4w9WgXcQ')).toBe('youtube');
      expect(livePlatformOf('https://fb.watch/abc/')).toBe('facebook');
      expect(livePlatformOf('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view')).toBe('drive');
      expect(livePlatformOf('https://twitter.com/haca/status/1')).toBe('x');
      expect(livePlatformOf('https://instagram.com.evil.com/reel/x')).toBe('other');
      expect(livePlatformOf('not a url')).toBe('other');
      expect(livePlatformOf('')).toBeNull();
      expect(livePlatformOf(null)).toBeNull();
      expect(youtubeThumbnailUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe('https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg');
      for (const url of ['https://www.instagram.com/reel/C8xYz12AbCd/', 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view', 'https://www.youtube.com/@haca', 'javascript:alert(1)']) {
        expect(youtubeThumbnailUrl(url), url).toBeNull();
      }
    });

    it('a piece saved without a calendar shows as "No calendar" and is not counted as SM', async () => {
      const handed = await list('admin', { q: 'Course brochure', tab: 'handed_over' });
      expect(handed.items[0]).toMatchObject({ calendar: '', calendarName: 'No calendar' });
      expect(titles(await list('admin', { q: TAG, tab: 'handed_over', calendar: 'none' }))).toEqual(['Course brochure']);
      expect(titles(await list('admin', { q: TAG, tab: 'handed_over', calendar: 'sm' }))).toEqual(['Skipped post reel', 'Admissions poster']);
    });

    it('no contact details anywhere in the list or the detail, for any role', async () => {
      for (const who of ['admin', 'creativeHead', 'sm', 'editorA']) {
        const text = JSON.stringify([await list(who, { q: TAG }), await list(who, { q: TAG, tab: 'handed_over' }), await detail(who, 'reel')]);
        expect(text, who).not.toMatch(/@pub-page-test|5550004444|"email"|"phone"/);
      }
    });
  });

  describe('Filters, search, paging, counts and types (in the database)', () => {
    it('calendar, type and case-insensitive topic search; regex characters are literal', async () => {
      expect(titles(await list('admin', { q: TAG, calendar: 'ads' }))).toEqual(['Offer short']);
      expect(titles(await list('admin', { q: TAG, calendar: 'sm', type: 'Static Post' }))).toEqual(['Late night post', 'Step only post']);
      expect(titles(await list('admin', { q: `${TAG} OFFER` }))).toEqual(['Offer short']);
      expect(titles(await list('admin', { q: 'campus REEL' }))).toEqual(['Campus reel']);
      expect((await list('admin', { q: '.*(' })).total).toBe(0);
      expect((await list('admin', { q: TAG, month: 'all' })).total).toBe(6);
    });

    it('paging: total and pages for the filtered set, each page in order', async () => {
      const p1 = await list('admin', { q: TAG, limit: 2, page: 1 });
      const p2 = await list('admin', { q: TAG, limit: 2, page: 2 });
      const p3 = await list('admin', { q: TAG, limit: 2, page: 3 });
      expect([p1.total, p1.pages, p3.items.length]).toEqual([5, 3, 1]);
      expect([...titles(p1), ...titles(p2), ...titles(p3)]).toEqual(POSTED);
      const sp = await list('admin', { q: TAG, type: 'Static Post', limit: 2, page: 2 });
      expect([sp.total, sp.pages, titles(sp)]).toEqual([3, 2, ['Step only post']]);
    });

    it('counts for both tabs and the type breakdown match the lists', async () => {
      const posted = await list('admin', { q: TAG });
      expect(posted.counts).toEqual({ posted: 5, handedOver: 3 });
      expect(posted.typeBreakdown).toEqual([
        { type: 'Static Post', label: 'Static Post', count: 3 },
        { type: 'Reel', label: 'Reel', count: 2 },
      ]);
      expect(posted.typeBreakdown.reduce((n, t) => n + t.count, 0)).toBe(posted.total);
      const handed = await list('admin', { q: TAG, tab: 'handed_over' });
      expect(handed.counts).toEqual({ posted: 5, handedOver: 3 });
      expect(handed.types.map((t) => t.type).sort()).toEqual(['Brochure', 'Poster', 'Reel']);
      // A type filter: the summary shows that type; the Type list and the other tab keep theirs.
      const reels = await list('admin', { q: TAG, type: 'Reel' });
      expect(reels.total).toBe(2);
      expect(reels.typeBreakdown).toEqual([{ type: 'Reel', label: 'Reel', count: 2 }]);
      expect(reels.types.map((t) => t.type)).toEqual(['Static Post', 'Reel']);
      expect(reels.counts).toEqual({ posted: 2, handedOver: 3 });
    });

    it('a fixed number of queries whatever the page size (no per-item queries)', async () => {
      const count = async (q) => {
        const seen = [];
        mongoose.set('debug', (collection, method) => seen.push(`${collection}.${method}`));
        try {
          await list('admin', q);
          await list('editorA', q);
        } finally {
          mongoose.set('debug', false);
        }
        return seen.filter((c) => !/^people\./.test(c));
      };
      const one = await count({ q: TAG, limit: 1 });
      const many = await count({ q: TAG, limit: 60 });
      expect(many).toEqual(one);
      // Admin: two aggregations; worker: the scope, two aggregations and their own steps on the page.
      // Each also reads the page's steps (postedBy, cover access) and their Design/Edit versions once.
      expect(one.filter((c) => c.startsWith('workitems.'))).toHaveLength(8);
      expect(one.filter((c) => c.startsWith('submissions.'))).toHaveLength(2);
      expect(one.filter((c) => c.startsWith('contentpieces.'))).toHaveLength(0);
    });

    it('malformed filters are 400; signed-out is 401', async () => {
      for (const q of [{ month: '2034-3' }, { calendar: 'tiktok' }, { tab: 'drafts' }]) {
        const res = await as('admin').get('/api/published', q);
        expect(res.status, JSON.stringify(q)).toBe(400);
        expect(res.body.error.code).toBe('INVALID_FILTER');
      }
      expect((await request(app).get('/api/published')).status).toBe(401);
      expect((await request(app).get(`/api/published/${ids.reel}`)).status).toBe(401);
    });
  });

  describe('Access: workers see only their pieces', () => {
    it('a worker sees only pieces where they owned a step, in both tabs; a filter cannot widen it', async () => {
      expect(titles(await list('editorA', { q: TAG }))).toEqual(['Campus reel', 'Step only post']);
      expect(titles(await list('editorA', { q: TAG, tab: 'handed_over' }))).toEqual(['Skipped post reel', 'Admissions poster']);
      expect(titles(await list('designerB', { q: TAG }))).toEqual(['Late night post', 'Offer short', 'Late post', 'Step only post']);
      expect((await list('nobody', { q: TAG })).total).toBe(0);
      expect((await list('nobody', { q: TAG })).counts).toEqual({ posted: 0, handedOver: 0 });
      expect((await list('editorA', { q: TAG, calendar: 'ads' })).total).toBe(0);
      expect((await list('editorA', { q: TAG })).counts).toEqual({ posted: 2, handedOver: 2 });
    });

    it('the detail of a piece outside the scope is 404, like an unknown or unfinished piece', async () => {
      await detail('editorA', 'short', 404);
      await detail('nobody', 'reel', 404);
      await detail('admin', 'draft', 404);
      await detail('admin', 'publishedAtOnly', 404);
      await detail('admin', 'posterOpen', 404);
      expect((await as('admin').get(`/api/published/${new mongoose.Types.ObjectId()}`)).status).toBe(404);
      expect((await as('admin').get('/api/published/not-an-id')).status).toBe(404);
    });
  });

  describe('Detail (side panel)', () => {
    it('card fields plus caption, hashtags, planned date, credits, preview, history count and the work to open', async () => {
      const d = await detail('sm', 'reel');
      expect(d).toMatchObject({
        id: ids.reel,
        tab: 'posted',
        caption: 'Winter on campus',
        hashtags: '#haca #campus',
        plannedDate: `${MONTH}-20`,
        onTime: true,
        platform: 'instagram',
        canEditLiveLink: true,
        liveLinkChanges: 0,
        finalOutput: null,
        preview: { source: 'live', embed: { kind: 'instagram_reel', embedUrl: 'https://www.instagram.com/reel/C8xYz12AbCd/embed', aspect: '9:16' } },
      });
      expect(d.credits).toEqual([
        { step: 'Script', name: `${TAG} editorA` },
        { step: 'Shoot', name: `${TAG} editorA` },
        { step: 'Edit', name: `${TAG} editorA` },
        { step: 'Post', name: `${TAG} sm` },
      ]);
      const post = await WorkItem.findOne({ contentPieceId: ids.reel, stageKey: 'Post' }).lean();
      expect(d.workId).toBe(String(post._id));
      // A worker opens their own latest step.
      const mine = await WorkItem.findOne({ contentPieceId: ids.reel, stageKey: 'Edit' }).lean();
      expect((await detail('editorA', 'reel')).workId).toBe(String(mine._id));
      // The list gives the same step to open.
      expect((await list('sm', { q: 'Campus reel' })).items[0].workId).toBe(String(post._id));
      expect((await list('editorA', { q: 'Campus reel' })).items[0].workId).toBe(String(mine._id));
    });

    it('credits list finished steps only; handed-over work shows its final design', async () => {
      expect((await detail('admin', 'stepOnly')).credits.map((c) => c.step)).toEqual(['Content', 'Post']);
      const poster = await detail('admin', 'poster');
      expect(poster).toMatchObject({ tab: 'handed_over', liveUrl: '', caption: '', liveLinkChanges: 0, canEditLiveLink: false });
      expect(poster.finalOutput).toEqual({ url: 'https://drive.google.com/file/d/1PosterFinalAbCdEf/view', label: 'Final design' });
      expect(poster.preview).toMatchObject({ source: 'final', label: 'Final design', embed: { kind: 'drive', aspect: '4:5' } });
      // The worker who owned Content (before Design) may not see the final design.
      expect((await detail('editorA', 'poster')).finalOutput).toBeNull();
      expect((await detail('designerB', 'poster')).finalOutput).not.toBeNull();
    });
  });

  it('other routes are unchanged for a worker (plan grid still not found)', async () => {
    expect((await as('editorA').get('/api/calendar-plans/grid', { calendar: 'sm', month: MONTH })).status).toBe(404);
  });

  describe('posting a site homepage is refused (web and API share the rule)', () => {
    it('the shared rule', () => {
      for (const url of ['https://www.instagram.com', 'https://www.instagram.com/', 'https://youtube.com/?feature=x']) {
        expect(livePostUrlError(url), url).toBe(SITE_ROOT_URL_ERROR);
        expect(isLivePostUrl(url), url).toBe(false);
      }
      expect(livePostUrlError('https://www.instagram.com/reel/C8xYz12AbCd/')).toBeNull();
    });

    it('marking posted with a homepage is 400 with the message, and nothing changes', async () => {
      const p = await piece('rootTry', { prefix: 'PUBF', topic: 'Root try', steps: [['Post', 'sm', 'In Progress']] });
      const post = await WorkItem.findOne({ contentPieceId: p._id, stageKey: 'Post' });
      await WorkItem.updateOne({ _id: post._id }, { $set: { startedAt: new Date(), rounds: [{ roundNumber: 1, startedAt: new Date(), intervals: [] }] } });
      const res = await as('sm').post(`/api/work/${post._id}/transition`, { toStatus: 'Published', publishedUrl: 'https://www.instagram.com/' });
      expect(res.status).toBe(400);
      expect(res.body.error.message).toContain(SITE_ROOT_URL_ERROR);
      expect((await WorkItem.findById(post._id).lean()).status).toBe('In Progress');
      const okRes = await as('sm').post(`/api/work/${post._id}/transition`, { toStatus: 'Published', publishedUrl: 'https://www.instagram.com/reel/C8xYz12AbCd/' });
      expect(okRes.status).toBe(200);
    });

    it('a homepage saved earlier is left as it is, and lists as a plain link', async () => {
      await piece('legacyRoot', { prefix: 'PUBF', topic: 'Legacy root', publishedAt: istDay('2034-07-03'), liveUrl: 'https://www.instagram.com/', steps: [['Edit', 'editorA'], ['Post', 'sm', 'Published']] });
      const [item] = (await list('admin', { month: '2034-07', q: 'Legacy root' })).items;
      expect(item).toMatchObject({ liveUrl: 'https://www.instagram.com/', platform: 'instagram', thumbnailUrl: null });
      expect((await detail('admin', 'legacyRoot')).preview).toEqual({ source: 'live', embed: { kind: 'link', label: 'Link' } });
    });
  });

  describe('Final asset preview when the live link does not embed (side panel)', () => {
    const FB = '2034-05';
    const DRIVE_VIDEO = 'https://drive.google.com/file/d/1FinalCutAbCdEfGh/view?usp=sharing';
    const DRIVE_DESIGN = 'https://drive.google.com/file/d/1FinalDesignAbCdEf/view';
    beforeAll(async () => {
      // A reel posted with a homepage: Script by designerB, Edit (final video) by editorA.
      await piece('fbReel', {
        prefix: 'PUBF', topic: 'Homepage reel', publishedAt: istDay(`${FB}-10`), liveUrl: 'https://www.instagram.com/',
        flags: { needsScript: true, needsShoot: false },
        steps: [['Script', 'designerB'], ['Edit', 'editorA', 'Approved', DRIVE_VIDEO], ['Post', 'sm', 'Published']],
      });
      // A design posted with an unknown link: the Design output is the final design.
      await piece('fbDesign', {
        prefix: 'PUBF', topic: 'Partner design', type: 'Static Post', publishedAt: istDay(`${FB}-11`), liveUrl: 'https://example.org/haca/p/1',
        steps: [['Content', 'editorA'], ['Design', 'designerB', 'Approved', DRIVE_DESIGN], ['Post', 'sm', 'Published']],
      });
      // A Drive folder as the final output: nothing to play.
      await piece('fbFolder', {
        prefix: 'PUBF', topic: 'Folder design', type: 'Static Post', publishedAt: istDay(`${FB}-12`), liveUrl: 'https://example.org/haca/p/2',
        steps: [['Design', 'designerB', 'Approved', 'https://drive.google.com/drive/folders/1FolderAbCdEfGhIj'], ['Post', 'sm', 'Published']],
      });
      // A live Drive file link embeds directly.
      await piece('fbLiveDrive', {
        prefix: 'PUBF', topic: 'Drive live reel', publishedAt: istDay(`${FB}-13`), liveUrl: 'https://drive.google.com/file/d/1LiveDriveAbCdEfG/view',
        steps: [['Edit', 'editorA', 'Approved', DRIVE_VIDEO], ['Post', 'sm', 'Published']],
      });
    }, 60000);

    it('uses the approved Edit output for a reel and the Design output for a post, labelled; the live link stays', async () => {
      const reel = await detail('admin', 'fbReel');
      expect(reel.preview).toEqual({
        source: 'final', label: 'Final video',
        embed: { kind: 'drive', embedUrl: 'https://drive.google.com/file/d/1FinalCutAbCdEfGh/preview', aspect: '9:16', label: 'Google Drive file' },
      });
      expect(reel.liveUrl).toBe('https://www.instagram.com/');
      expect(reel.finalOutput).toEqual({ url: DRIVE_VIDEO, label: 'Final video' });
      expect((await detail('admin', 'fbDesign')).preview).toMatchObject({ source: 'final', label: 'Final design', embed: { kind: 'drive', aspect: '4:5' } });
      expect((await detail('admin', 'fbFolder')).preview).toEqual({ source: 'live', embed: { kind: 'link', label: 'Link' } });
      expect((await detail('admin', 'fbFolder')).finalOutput).toBeNull();
      expect((await detail('admin', 'fbLiveDrive')).preview).toMatchObject({ source: 'live', embed: { kind: 'drive', embedUrl: 'https://drive.google.com/file/d/1LiveDriveAbCdEfG/preview', aspect: '9:16' } });
      // The list carries no preview and never an embed.
      const listed = await list('admin', { month: FB, q: 'PUBF' });
      expect(listed.items.every((i) => !('preview' in i) && !('embed' in i))).toBe(true);
    });

    it('follows the Phase 3 output rules for workers', async () => {
      // editorA owns the Edit step: sees the final video.
      expect((await detail('editorA', 'fbReel')).preview.source).toBe('final');
      // designerB owned only Script, before Edit: the final video stays hidden.
      const b = await detail('designerB', 'fbReel');
      expect(b.preview).toEqual({ source: 'live', embed: { kind: 'link', label: 'Link' } });
      expect(b.finalOutput).toBeNull();
      // designerB owns the Design step of the post: sees the final design; editorA (Content, earlier) does not.
      expect((await detail('designerB', 'fbDesign')).preview.source).toBe('final');
      expect((await detail('editorA', 'fbDesign')).preview.source).toBe('live');
    });
  });

  describe('Edit live link', () => {
    let pieceId;
    let postId;
    const POSTED = '2034-06-10';
    beforeAll(async () => {
      const p = await piece('editMe', {
        prefix: 'PUBF', topic: 'Edit me', publishedAt: istDay(POSTED), liveUrl: 'https://www.instagram.com/',
        steps: [['Edit', 'editorA'], ['Post', 'sm', 'Published']],
        postStep: { postedAt: istDay(POSTED), publishedUrl: 'https://www.instagram.com/' },
      });
      pieceId = String(p._id);
      postId = String((await WorkItem.findOne({ contentPieceId: p._id, stageKey: 'Post' }).lean())._id);
    }, 60000);
    const put = (who, liveUrl) => request(app).put(`/api/published/${pieceId}/live-link`).set('Authorization', `Bearer ${tokens[who]}`).send({ liveUrl });

    it('the leads and workers get 403; the read-only heads get 403 READ_ONLY_ROLE; nothing changes', async () => {
      for (const who of ['creativeLead', 'growthLead', 'editorA']) {
        const r = await put(who, 'https://www.instagram.com/reel/C8xYz12AbCd/');
        expect(r.status, who).toBe(403);
        expect(r.body.error.code, who).toBe('FORBIDDEN_ROLE');
      }
      for (const who of ['creativeHead', 'productionHead']) {
        const r = await put(who, 'https://www.instagram.com/reel/C8xYz12AbCd/');
        expect(r.status, who).toBe(403);
        expect(r.body.error.code, who).toBe('READ_ONLY_ROLE');
      }
      expect((await ContentPiece.findById(pieceId).lean()).liveUrl).toBe('https://www.instagram.com/');
    });

    it('the same rule as posting: a homepage, http or junk is 400', async () => {
      for (const bad of ['https://www.instagram.com/', 'http://www.instagram.com/reel/C8xYz12AbCd/', 'javascript:alert(1)', '']) {
        const r = await put('sm', bad);
        expect(r.status, bad).toBe(400);
        expect(r.body.error.code).toBe('INVALID_LIVE_URL');
      }
      expect((await put('sm', 'https://www.instagram.com/')).body.error.message).toBe(SITE_ROOT_URL_ERROR);
    });

    it('the SM Manager updates the piece and the Post step together, keeps the posted date, and it is logged', async () => {
      const r = await put('sm', 'https://www.instagram.com/reel/C8xYz12AbCd/');
      expect(r.status).toBe(200);
      expect(r.body.data).toEqual({ liveUrl: 'https://www.instagram.com/reel/C8xYz12AbCd/', changed: true });
      const p = await ContentPiece.findById(pieceId).lean();
      const step = await WorkItem.findById(postId).lean();
      expect(p.liveUrl).toBe('https://www.instagram.com/reel/C8xYz12AbCd/');
      expect(step.publishedUrl).toBe('https://www.instagram.com/reel/C8xYz12AbCd/');
      expect(p.publishedAt.toISOString()).toBe(istDay(POSTED).toISOString());
      expect(step.postedAt.toISOString()).toBe(istDay(POSTED).toISOString());
      expect(step.status).toBe('Published');
      const ev = await ActivityEvent.findOne({ entityId: { $in: [step._id, postId] }, action: 'live_link.changed' }).lean();
      expect(ev.metadata).toMatchObject({ from: 'https://www.instagram.com/', to: 'https://www.instagram.com/reel/C8xYz12AbCd/' });
      expect(String(ev.actorId)).toBe(String(P.sm._id));
      // The panel now embeds it and counts the change.
      const d = (await as('admin').get(`/api/published/${pieceId}`)).body.data;
      expect(d.preview.embed.kind).toBe('instagram_reel');
      expect(d.liveLinkChanges).toBe(1);
    });

    it('admin may too; the same link again changes nothing', async () => {
      const r = await put('admin', 'https://youtu.be/dQw4w9WgXcQ');
      expect(r.status).toBe(200);
      expect((await ContentPiece.findById(pieceId).lean()).liveUrl).toBe('https://youtu.be/dQw4w9WgXcQ');
      const again = await put('admin', 'https://youtu.be/dQw4w9WgXcQ');
      expect(again.body.data.changed).toBe(false);
      expect(await ActivityEvent.countDocuments({ entityId: { $in: [new mongoose.Types.ObjectId(postId), postId] }, action: 'live_link.changed' })).toBe(2);
    });

    it('the generic PATCH refuses publishedUrl ("Use Edit live link"); others keep their 403; other fields still save', async () => {
      const before = await WorkItem.findById(postId).lean();
      for (const [who, body] of [
        ['sm', { publishedUrl: 'https://www.instagram.com/reel/C9zzzzzzzzz/' }],
        ['admin', { publishedUrl: 'https://www.instagram.com/reel/C9zzzzzzzzz/' }],
        ['admin', { publishedUrl: before.publishedUrl }],
        ['admin', { publishedUrl: '' }],
        ['admin', { title: 'Renamed', publishedUrl: 'https://youtu.be/dQw4w9WgXcQ' }],
      ]) {
        const r = await as(who).patch(`/api/work/${postId}`, body);
        expect(r.status, `${who} ${JSON.stringify(body)}`).toBe(400);
        expect(r.body.error.code).toBe('USE_EDIT_LIVE_LINK');
        expect(r.body.error.message).toContain('Use Edit live link');
      }
      // Someone who cannot edit the step at all keeps the access answer (403), as before.
      expect((await as('editorA').patch(`/api/work/${postId}`, { publishedUrl: 'https://www.instagram.com/reel/C9zzzzzzzzz/' })).status).toBe(403);
      const after = await WorkItem.findById(postId).lean();
      expect(after.publishedUrl).toBe(before.publishedUrl);
      expect(after.title).toBe(before.title);
      expect((await ContentPiece.findById(pieceId).lean()).liveUrl).toBe(before.publishedUrl);
      // A PATCH without publishedUrl is unaffected.
      const ok = await as('admin').patch(`/api/work/${postId}`, { title: `${before.title} (checked)` });
      expect(ok.status).toBe(200);
      expect((await WorkItem.findById(postId).lean()).publishedUrl).toBe(before.publishedUrl);
    });

    it('a piece not posted yet is 409; an unknown piece 404', async () => {
      const p = await piece('notPosted', { prefix: 'PUBF', topic: 'Not posted yet', steps: [['Post', 'sm', 'In Progress']] });
      const r = await request(app).put(`/api/published/${p._id}/live-link`).set('Authorization', `Bearer ${tokens.sm}`).send({ liveUrl: 'https://www.instagram.com/reel/C8xYz12AbCd/' });
      expect(r.status).toBe(409);
      expect(r.body.error.code).toBe('NOT_POSTED');
      const missing = await request(app).put(`/api/published/${new mongoose.Types.ObjectId()}/live-link`).set('Authorization', `Bearer ${tokens.sm}`).send({ liveUrl: 'https://www.instagram.com/reel/C8xYz12AbCd/' });
      expect(missing.status).toBe(404);
    });
  });
  describe('Card extras: postedBy and coverUrl', () => {
    const CM = '2034-08';
    const img = (name) => ({ url: `uploads/2034/08/${name}`, mime: 'image/png', name });
    const version = (step, owner, files, extra = {}) =>
      Submission.create({ workItemId: step._id, stageKey: step.stageKey, version: 1, kind: 'image', status: 'approved', submittedById: P[owner]._id, submittedAt: new Date(), files, ...extra });
    const stepOf = (pieceKey, stageKey) => WorkItem.findOne({ contentPieceId: ids[pieceKey], stageKey }).lean();
    const byTitle = async (who, q = {}) =>
      Object.fromEntries((await list(who, { month: CM, q: 'PUBF Cover', ...q })).items.map((i) => [i.title.replace('PUBF Cover ', ''), i]));

    beforeAll(async () => {
      for (const [key, role] of [['writerC', 'executive'], ['posterD', 'executive']]) {
        P[key] = await Person.create({ name: `${TAG} ${key}`, email: `${key}@pub-page-test.com`, phone: '+15550004444', role, status: 'active' });
        tokens[key] = make(P[key]);
      }
      // The poster has a profile photo (a stored key).
      await Person.updateOne({ _id: P.posterD._id }, { $set: { avatarStorageKey: 'uploads/avatars/avatar-posterd.png', avatarUrl: 'uploads/avatars/avatar-posterd.png' } });
      const posted = (key, topic, steps, liveUrl = 'https://www.instagram.com/p/C8xYz12AbCd/') =>
        piece(key, { prefix: 'PUBF', topic: `Cover ${topic}`, type: 'Static Post', publishedAt: istDay(`${CM}-10`), liveUrl, steps });
      // Design and Edit both have an image: Design wins. Written by writerC (before Design), posted by posterD (after).
      await posted('cDesign', 'design first', [['Content', 'writerC'], ['Design', 'designerB'], ['Edit', 'editorA'], ['Post', 'posterD', 'Published']]);
      await version(await stepOf('cDesign', 'Design'), 'designerB', [{ url: 'https://drive.google.com/file/d/1NotStoredAbCdEf/view', name: 'drive' }, img('design-cover.png')]);
      await version(await stepOf('cDesign', 'Edit'), 'editorA', [img('edit-thumb.png')]);
      // No Design image (a Drive link only, and a pdf): the Edit image.
      await posted('cEdit', 'edit next', [['Design', 'designerB'], ['Edit', 'editorA'], ['Post', 'sm', 'Published']]);
      await version(await stepOf('cEdit', 'Design'), 'designerB', [{ url: 'https://drive.google.com/file/d/1DriveOnlyAbCdEf/view', name: 'drive' }, { url: 'uploads/2034/08/brief.pdf', mime: 'application/pdf', name: 'brief.pdf' }]);
      await version(await stepOf('cEdit', 'Edit'), 'editorA', [img('edit-frame.png')]);
      // No stored image: the YouTube thumbnail.
      await posted('cYoutube', 'youtube', [['Edit', 'editorA'], ['Post', 'sm', 'Published']], 'https://youtube.com/shorts/dQw4w9WgXcQ');
      // Nothing: null (branded cover).
      await posted('cNone', 'none', [['Design', 'designerB'], ['Post', 'sm', 'Published']]);
      // v1 approved without an image; the image is only in v2, sent back for changes: not used.
      await posted('cRejected', 'rejected', [['Design', 'designerB'], ['Post', 'sm', 'Published']]);
      await version(await stepOf('cRejected', 'Design'), 'designerB', [{ url: 'https://drive.google.com/file/d/1ApprovedV1AbCdEf/view', name: 'v1' }]);
      await version(await stepOf('cRejected', 'Design'), 'designerB', [img('rejected.png')], { version: 2, status: 'changes_requested' });
      // Handed over: the final step's owner handed it over.
      await piece('cHanded', { prefix: 'PUBF', topic: 'Cover handed', type: 'Poster', steps: [['Design', 'designerB']], approvedOn: `${CM}-12` });
      await version(await stepOf('cHanded', 'Design'), 'designerB', [img('poster.png')]);
    }, 60000);

    it('each item has postedBy { name, avatarUrl } and coverUrl, and no contact fields', async () => {
      const items = await byTitle('admin');
      const item = items['design first'];
      expect(item.postedBy).toEqual({ name: `${TAG} posterD`, avatarUrl: '/uploads/avatars/avatar-posterd.png' });
      expect(Object.keys(item.postedBy).sort()).toEqual(['avatarUrl', 'name']);
      expect(items['edit next'].postedBy).toEqual({ name: `${TAG} sm`, avatarUrl: null });
      const text = JSON.stringify(await list('admin', { month: CM, q: 'PUBF Cover' }));
      expect(text).not.toMatch(/@pub-page-test|5550004444|"email"|"phone"|avatarStorageKey|storageKey/);
      const handed = (await list('admin', { month: CM, q: 'PUBF Cover', tab: 'handed_over' })).items;
      expect(handed.map((i) => [i.title, i.postedBy?.name])).toEqual([['PUBF Cover handed', `${TAG} designerB`]]);
    });

    it('coverUrl order: approved Design image, then approved Edit image, then the YouTube thumbnail, else null', async () => {
      const items = await byTitle('admin');
      expect(items['design first'].coverUrl).toBe('/uploads/2034/08/design-cover.png');
      expect(items['edit next'].coverUrl).toBe('/uploads/2034/08/edit-frame.png');
      expect(items.youtube.coverUrl).toBe('https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg');
      expect(items.youtube.thumbnailUrl).toBe('https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg');
      expect(items.none.coverUrl).toBeNull();
      expect(items.rejected.coverUrl).toBeNull();
      const [handed] = (await list('admin', { month: CM, q: 'PUBF Cover', tab: 'handed_over' })).items;
      expect(handed.coverUrl).toBe('/uploads/2034/08/poster.png');
      // The detail carries the same fields.
      expect((await detail('admin', 'cDesign')).coverUrl).toBe('/uploads/2034/08/design-cover.png');
    });

    it('RBAC: a worker gets a stored cover only from a step whose output they may open', async () => {
      // posterD owns Post (after Design): may open the approved Design output.
      expect((await byTitle('posterD'))['design first'].coverUrl).toBe('/uploads/2034/08/design-cover.png');
      // writerC owns Content (before Design): may not, so no stored cover (and no YouTube link here).
      const writer = await byTitle('writerC');
      expect(Object.keys(writer)).toEqual(['design first']);
      expect(writer['design first'].coverUrl).toBeNull();
      expect(writer['design first'].postedBy).toEqual({ name: `${TAG} posterD`, avatarUrl: '/uploads/avatars/avatar-posterd.png' });
      expect((await detail('writerC', 'cDesign')).coverUrl).toBeNull();
      // The file endpoint agrees: writerC cannot refresh the Design file, posterD can.
      const refresh = (who) => request(app).post('/api/files/refresh').set('Authorization', `Bearer ${tokens[who]}`).send({ url: '/uploads/2034/08/design-cover.png' });
      expect((await refresh('writerC')).status).toBe(404);
      expect((await refresh('posterD')).status).toBe(200);
      // Leadership sees every cover.
      expect((await byTitle('creativeHead'))['edit next'].coverUrl).toBe('/uploads/2034/08/edit-frame.png');
    });
  });
});
