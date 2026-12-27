export type NoticeSeverity = "info" | "success" | "warning" | "error";

export interface FeedbackNoticeData {
  id: number;
  severity: NoticeSeverity;
  title: string;
  message: string;
}

export const FeedbackNotice = ({
  notice,
  onDismiss,
}: {
  notice: FeedbackNoticeData;
  onDismiss?: () => void;
}) => (
  <section
    className={`feedback-notice feedback-notice-${notice.severity}`}
    role={notice.severity === "error" ? "alert" : "status"}
    aria-live={notice.severity === "error" ? "assertive" : "polite"}
  >
    <div className="flex items-start justify-between gap-4">
      <div>
        <strong className="block text-sm">{notice.title}</strong>
        <p className="mt-1 text-xs leading-5">{notice.message}</p>
      </div>
      {onDismiss && (
        <button type="button" onClick={onDismiss} aria-label="Dismiss notification" className="notice-dismiss">
          <svg aria-hidden="true" viewBox="0 0 20 20"><path d="m5 5 10 10M15 5 5 15" /></svg>
        </button>
      )}
    </div>
  </section>
);

export const FeedbackNoticeStack = ({
  notices,
  onDismiss,
}: {
  notices: FeedbackNoticeData[];
  onDismiss: (id: number) => void;
}) => (
  <div className="pointer-events-none fixed right-4 top-20 z-[90] grid w-[min(24rem,calc(100vw-2rem))] gap-2">
    {notices.map((notice) => (
      <div key={notice.id} className="pointer-events-auto">
        <FeedbackNotice notice={notice} onDismiss={() => onDismiss(notice.id)} />
      </div>
    ))}
  </div>
);
