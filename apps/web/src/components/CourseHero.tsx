import { useState } from 'react';
import type { CoursePage } from '../lib/models';
import { coverUrl } from '../lib/api/rpc';
import { Icon } from './Icon';

const keyFor = (page: CoursePage) => `fmid.course.closed:${page.name}`;
const readClosed = (page: CoursePage) => { try { return localStorage.getItem(keyFor(page)) === '1'; } catch { return false; } };
const writeClosed = (page: CoursePage, closed: boolean) => { try { if (closed) localStorage.setItem(keyFor(page), '1'); else localStorage.removeItem(keyFor(page)); } catch { /* storage can be blocked; the toggle still works for this visit */ } };

/**
 * The course banner at the top of the learner's Today page. Every word of it is written by the admin
 * (Cohorts page): course title, welcome line, description and objectives.
 * Brand rules (guidelines, April 2025): solid Indigo Dye when there is no photo; with a photo, the photo sits in a
 * parallelogram cut at the supergraphic angle, with the translucent supergraphic over it. White text, never black.
 * `coverSrc` lets the admin editor preview a photo that has not been uploaded yet.
 */
export function CourseHero({ page, coverSrc, preview }: { page: CoursePage; coverSrc?: string | null; preview?: boolean }) {
  const img = coverSrc ?? coverUrl(page.cover_path);
  const paragraphs = (page.description ?? '').split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const objectives = page.objectives.filter((o) => o.trim());
  const hasMore = paragraphs.length > 0 || objectives.length > 0;
  // Open the first time, then remember the learner's choice so a returning learner sees the check-in straight away.
  const [closed, setClosed] = useState(() => !preview && readClosed(page));
  const open = preview || !closed;
  const toggle = () => { setClosed(open); writeClosed(page, open); };
  return (
    <section className={`coursehero${img ? ' has-img' : ''}${preview ? ' is-preview' : ''}`} aria-label="Your course">
      <div className="coursehero-in">
        <div className="coursehero-copy">
          <h1 className="display">{page.course_title?.trim() || page.name}</h1>
          {page.welcome_text?.trim() && <p className="coursehero-welcome">{page.welcome_text.trim()}</p>}
          {hasMore && (
            <div id="course-more" className={`reveal${open ? ' open' : ''}`}>
              <div className="reveal-in">
                <div className="coursehero-body">{paragraphs.map((p, i) => <p key={i}>{p}</p>)}</div>
                {objectives.length > 0 && (
                  <div className="coursehero-obj">
                    <h2>Objectives</h2>
                    <ul>{objectives.map((o, i) => <li key={i}>{o}</li>)}</ul>
                  </div>
                )}
              </div>
            </div>
          )}
          {hasMore && !preview && (
            <button type="button" className="coursehero-toggle" aria-expanded={open} aria-controls="course-more" onClick={toggle}>
              {open ? 'Hide course details' : 'Show course details'}<Icon name="chevron" size={16} />
            </button>
          )}
        </div>
      </div>
      {img && <div className="coursehero-photo" aria-hidden="true"><div className="slantbox"><img src={img} alt="" /></div></div>}
      <span className="supergraphic" aria-hidden="true" />
    </section>
  );
}
