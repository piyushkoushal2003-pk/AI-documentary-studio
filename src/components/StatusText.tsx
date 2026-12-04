import { AlertCircle, Check, Clock, Loader2 } from 'lucide-react';

interface StatusLabelProps {
  status: 'idle' | 'generating' | 'rendering' | 'completed' | 'failed' | 'queued' | 'running' | 'cancelled';
  labelOverride?: string;
}

export function StatusText({ status, labelOverride }: StatusLabelProps) {
  switch (status) {
    case 'completed':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400 whitespace-nowrap">
          <Check className="w-3.5 h-3.5 shrink-0" />
          {labelOverride || 'Completed'}
        </span>
      );
    case 'generating':
    case 'rendering':
    case 'running':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#dfc07f] whitespace-nowrap">
          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
          {labelOverride || (status === 'rendering' ? 'Rendering' : 'In Progress')}
        </span>
      );
    case 'failed':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-400 whitespace-nowrap">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          {labelOverride || 'Failed'}
        </span>
      );
    case 'cancelled':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-400 whitespace-nowrap">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          {labelOverride || 'Cancelled'}
        </span>
      );
    case 'queued':
    case 'idle':
    default:
      return (
        <span className="inline-flex items-center gap-1.5 text-xs text-zinc-500 whitespace-nowrap">
          <Clock className="w-3.5 h-3.5 shrink-0" />
          {labelOverride || 'Not Started'}
        </span>
      );
  }
}

interface ProgressBarProps {
  value: number;
  className?: string;
}

export function ProgressBar({ value, className = '' }: ProgressBarProps) {
  const clamped = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div className={`w-full h-1.5 bg-zinc-800/90 rounded-full overflow-hidden ${className}`}>
      <div
        className="h-full bg-[#c8a45d] transition-[width] duration-300 ease-out"
        style={{ width: `${clamped}%` }}
      />
    </div>
  );
}
