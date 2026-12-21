import React, { useState } from 'react';
import { ExternalLink, Headphones, Megaphone, MessageCircle, X } from 'lucide-react';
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
  const [open, setOpen] = useState(false);

  const supportUrl = safeHttpUrl(settings?.supportUrl);
  const channelUrl = safeHttpUrl(settings?.channelUrl);
  const paymentGroupUrl = safeHttpUrl(settings?.paymentGroupUrl);

  const links = [
    supportUrl && {
      key: 'support',
      label: 'লাইভ সাপোর্ট',
      sub: 'সরাসরি সাহায্য নিন',
      url: supportUrl,
      icon: Headphones,
      iconClass: 'bg-[#E6F6EA] text-[#15803D]',
    },
    channelUrl && {
      key: 'channel',
      label: 'টেলিগ্রাম চ্যানেল',
      sub: 'সর্বশেষ আপডেট দেখুন',
      url: channelUrl,
      icon: Megaphone,
      iconClass: 'bg-[#E6F3FB] text-[#0284C7]',
    },
    paymentGroupUrl && {
      key: 'payment',
      label: 'পেমেন্ট গ্রুপ',
      sub: 'লাইভ পেমেন্ট প্রুফ',
      url: paymentGroupUrl,
      icon: MessageCircle,
      iconClass: 'bg-[#E6F6F2] text-[#0F766E]',
    },
  ].filter(Boolean) as Array<{
    key: string;
    label: string;
    sub: string;
    url: string;
    icon: typeof Headphones;
    iconClass: string;
  }>;

  if (links.length === 0) return null;

  const handleToggle = () => {
    triggerHaptic('light');
    setOpen((prev) => !prev);
  };

  const handleOpenLink = (url: string) => {
    triggerHaptic('light');
    setOpen(false);
    openExternalLink(url);
  };

  return (
    <div className="fixed right-4 bottom-[86px] z-40 flex flex-col items-end gap-2.5 lg:right-6 lg:bottom-6">
      {open && (
        <div className="leaf-card w-[248px] overflow-hidden p-3 shadow-[0_18px_38px_-14px_rgba(12,35,22,0.28)]">
          <div className="mb-2 flex items-center justify-between px-1">
            <span className="text-xs font-extrabold text-[#0C2316]">সাপোর্ট ও কমিউনিটি</span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="flex h-6 w-6 items-center justify-center rounded-full bg-[#EFF7F1] text-[#506C5B] hover:text-[#0C2316]"
              aria-label="Close support widget"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="space-y-1.5">
            {links.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => handleOpenLink(item.url)}
                  className="flex w-full items-center gap-2.5 rounded-xl border border-[#DCECE0] bg-white px-2.5 py-2 text-left transition-colors hover:bg-[#F1FAF3]"
                >
                  <span
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${item.iconClass}`}
                  >
                    <Icon className="h-4 w-4" strokeWidth={2.1} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-bold text-[#0C2316]">
                      {item.label}
                    </span>
                    <span className="block truncate text-[10px] text-[#506C5B]">{item.sub}</span>
                  </span>
                  <ExternalLink className="h-3.5 w-3.5 shrink-0 text-[#7A9583]" />
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Icon-only animated floating Support button */}
      <div className={`relative ${open ? '' : 'animate-support-float'}`}>
        {!open && (
          <span
            aria-hidden="true"
            className="animate-support-ring pointer-events-none absolute inset-0 rounded-full bg-[#10B981]"
          />
        )}
        <button
          type="button"
          onClick={handleToggle}
          aria-label={open ? 'Close support menu' : 'Open support menu'}
          className="leaf-btn-primary relative flex h-13 w-13 items-center justify-center rounded-full shadow-[0_12px_26px_-6px_rgba(5,150,105,0.78)] ring-2 ring-white transition-transform duration-200 active:scale-90"
        >
          {open ? (
            <X className="h-5 w-5 transition-transform duration-200" strokeWidth={2.3} />
          ) : (
            <Headphones className="h-5.5 w-5.5 transition-transform duration-200" strokeWidth={2.2} />
          )}
        </button>
      </div>
    </div>
  );
};
