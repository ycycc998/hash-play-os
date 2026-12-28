import * as React from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@admin/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@admin/components/ui/dialog';
import { Label } from '@admin/components/ui/label';
import { Textarea } from '@admin/components/ui/textarea';

interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: React.ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  loading?: boolean;
  /** 需要填写原因（封禁时可选填，展示输入框） */
  reason?: {
    value: string;
    onChange: (value: string) => void;
    label: string;
    placeholder?: string;
    hint?: string;
    maxLength?: number;
  };
  error?: string | null;
  onConfirm: () => void;
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  cancelLabel = '取消',
  destructive = false,
  loading = false,
  reason,
  error,
  onConfirm,
}: ConfirmDialogProps) {
  return (
    <Dialog open={open} onOpenChange={(next) => (!loading ? onOpenChange(next) : undefined)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription asChild>
            <div>{description}</div>
          </DialogDescription>
        </DialogHeader>

        {reason && (
          <div className="mt-4 space-y-1.5">
            <Label htmlFor="confirm-reason">{reason.label}</Label>
            <Textarea
              id="confirm-reason"
              value={reason.value}
              maxLength={reason.maxLength ?? 200}
              placeholder={reason.placeholder}
              onChange={(e) => reason.onChange(e.target.value)}
              rows={3}
            />
            <div className="flex items-center justify-between text-[12px] text-muted-foreground">
              <span>{reason.hint}</span>
              <span className="tabular-nums">
                {reason.value.length}/{reason.maxLength ?? 200}
              </span>
            </div>
          </div>
        )}

        {error && (
          <p role="alert" className="mt-3 rounded-lg bg-destructive/10 px-3 py-2 text-[13px] text-destructive">
            {error}
          </p>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" disabled={loading} onClick={() => onOpenChange(false)}>
            {cancelLabel}
          </Button>
          <Button
            type="button"
            variant={destructive ? 'destructive' : 'default'}
            disabled={loading}
            onClick={onConfirm}
          >
            {loading && <Loader2 className="animate-spin" aria-hidden="true" />}
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
