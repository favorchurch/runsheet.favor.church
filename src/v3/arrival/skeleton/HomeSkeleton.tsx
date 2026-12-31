'use client';

import { PageHeader } from '@/v3/shell/PageHeader';

const CARDS = [0, 1];
/** Widths of the cue titles, in percent, so the lines read as text. */
const CUES = [46, 62, 38, 54, 34, 58, 42];

/** A grey block on one line of text. The line keeps its real height, so the text that replaces it moves nothing. */
function Bar({ width }: { width: string }) {
  return (
    <span className="v3-ar-bar" style={{ width }}>
      &nbsp;
    </span>
  );
}

/**
 * Home before anything is known: the day, its cards and their cues as grey shapes. It is built from Home's
 * own classes (HomeDayScreen), so each shape has the place and height of what replaces it.
 */
export function HomeSkeleton() {
  return (
    <>
      <PageHeader
        title={
          <>
            <span className="v3-hd-t-mob">Runsheet</span>
            <span className="v3-hd-t-desk">Home</span>
          </>
        }
      />
      <div className="v3-page v3-hd-page" aria-busy="true">
        <span className="v3-vh" role="status">
          Loading home
        </span>
        <div aria-hidden="true" className="v3-ar-home">
          <p className="v3-hd-eyebrow">
            <Bar width="calc(var(--s6) * 4)" />
          </p>
          <p className="v3-page-title v3-hd-date">
            <Bar width="min(calc(var(--s6) * 8), 70%)" />
          </p>
          <p className="v3-hd-daymeta">
            <Bar width="calc(var(--s2) * 22)" />
          </p>
          <div className="v3-hd-grid">
            {CARDS.map((card) => (
              <div className="v3-hd-card" key={card}>
                <div className="v3-hd-top">
                  <p className="v3-hd-when v3-date-num">
                    <Bar width="calc(var(--s3) * 7)" />
                  </p>
                  <p className="v3-hd-meta">
                    <Bar width="calc(var(--s2) * 19)" />
                  </p>
                </div>
                <div className="v3-hd-sec">
                  <p className="v3-hd-sub">
                    <Bar width="calc(var(--s5) * 3)" />
                  </p>
                  <ul className="v3-hd-cues">
                    {CUES.map((width) => (
                      <li className="v3-hd-cue" key={width}>
                        <Bar width="calc(var(--s3) * 3)" />
                        <Bar width={`${width}%`} />
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="v3-hd-go">
                  <Bar width="calc(var(--s6) * 4)" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}
