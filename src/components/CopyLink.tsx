import { useState } from 'react';
import { useI18n } from '../i18n';

export function CopyLink({ url }: { url: string }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  return (
    <span className="copy-link">
      <input readOnly value={url} onFocus={(e) => e.target.select()} />
      <button
        onClick={async () => {
          await navigator.clipboard.writeText(url);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}
      >
        {copied ? t('home.copied') : t('home.copy')}
      </button>
    </span>
  );
}

export const shareUrl = (slug: string) => `${location.origin}/s/${slug}`;
export const teamUrl = (slug: string) => `${location.origin}/t/${slug}`;
