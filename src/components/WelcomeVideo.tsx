type WelcomeVideoProps = {
  src: string;
  transcript: string;
  captionsSrc?: string;
};

/** The welcome video is served from a durable URL supplied at publication time. */
export function WelcomeVideo({ src, transcript, captionsSrc }: WelcomeVideoProps) {
  return (
    <div>
      <div className="overflow-hidden rounded-[1.25rem] border-[8px] border-[#020d24] bg-[#020d24]">
        <video
          className="aspect-video w-full"
          controls
          playsInline
          preload="metadata"
          aria-label="Welcome to SSTA"
        >
          <source src={src} type="video/mp4" />
          {captionsSrc ? <track kind="captions" src={captionsSrc} srcLang="en" label="English" default /> : null}
          Your browser does not support embedded video. <a href={src}>Download the welcome video</a>.
        </video>
      </div>
      <details className="mt-4 rounded-2xl border border-[#18aee5]/20 bg-white px-5 py-4">
        <summary className="cursor-pointer text-sm font-black text-[#0067b1]">Read the video transcript</summary>
        <p className="mt-3 text-sm font-semibold leading-7 text-[#53647c]">{transcript}</p>
      </details>
    </div>
  );
}
