import React, { useCallback, useRef, useState } from 'react';
import type { UserProfile } from '../../shared/types.ts';
import { TreeSimulator3D } from './TreeSimulator3D.tsx';

interface TreeGameViewProps {
  user: UserProfile;
}

export const TreeGameView: React.FC<TreeGameViewProps> = ({ user }) => {
  const [showComingSoon, setShowComingSoon] = useState(false);
  const timerRef = useRef<number | null>(null);

  const handleTap = useCallback(() => {
    setShowComingSoon(true);
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      setShowComingSoon(false);
    }, 1800);
  }, []);

  return (
    <div className="fixed inset-0 z-20 lg:top-16">
      <TreeSimulator3D
        stage={Math.max(4, user.treeStage)}
        fullscreen
        minimal
        onTapScene={handleTap}
      />

      {showComingSoon && (
        <div
          role="status"
          className="pointer-events-none fixed top-1/2 left-1/2 z-30 -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-[rgba(15,36,24,0.88)] px-6 py-3 text-base font-bold tracking-tight text-white shadow-xl border border-white/15"
        >
          Coming Soon
        </div>
      )}
    </div>
  );
};
