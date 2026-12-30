import React from 'react';
import { Headphones } from 'lucide-react';
import type { AppSettings } from '../../shared/types.ts';
import { openExternalLink, triggerHaptic } from '../lib/telegram.ts';

interface SupportWidgetProps {
  settings?: AppSettings;
}

function safeHttpUrl(raw?: string): string {
  const clean = (raw || '').trim();
  return clean.startsWith('https://') || clean.startsWith('http://') ? clean : '';
}

export const SupportWidget: React.FC<SupportWidgetProps> = ({ settings }) => {
  const targetUrl =
    safeHttpUrl(settings?.supportUrl) ||
    safeHttpUrl(settings?.channelUrl) ||
    safeHttpUrl(settings?.paymentGroupUrl);

  if (!targetUrl) return null;

  const handleOpenSupport = () => {
    triggerHaptic('light');
    openExternalLink(targetUrl);
  };

  return (
    <div className="fixed right-4 bottom-[86px] z-40 lg:right-6 lg:bottom-6">
      <div className="animate-support-float relative">
        <span
          aria-hidden="true"
          className="animate-support-ring pointer-events-none absolute inset-0 rounded-full bg-[#10B981]"
        />
        <button
          type="button"
          onClick={handleOpenSupport}
          aria-label="Open support link"
          className="leaf-btn-primary relative flex h-13 w-13 items-center justify-center rounded-full shadow-[0_12px_26px_-6px_rgba(5,150,105,0.78)] ring-2 ring-white transition-transform duration-200 active:scale-90"
        >
          <Headphones className="h-5.5 w-5.5" strokeWidth={2.2} />
        </button>
      </div>
    </div>
  );
};
