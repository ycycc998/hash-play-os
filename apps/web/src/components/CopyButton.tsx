import { useTranslation } from 'react-i18next';
import { Copy } from 'lucide-react';
import { Button, type ButtonProps } from '@web/components/ui/button';
import { useToast } from '@web/components/ui/toast';
import { copyToClipboard } from '@web/lib/share';
import { hapticError, hapticSuccess } from '@web/lib/telegram';

interface CopyButtonProps extends Omit<ButtonProps, 'onClick' | 'value'> {
  value: string;
}

export function CopyButton({ value, variant = 'outline', size = 'default', children, ...rest }: CopyButtonProps) {
  const { t } = useTranslation();
  const { toast } = useToast();

  const handleCopy = async () => {
    const ok = await copyToClipboard(value);
    if (ok) {
      hapticSuccess();
      toast(t('common.copied'), 'success');
    } else {
      hapticError();
      toast(t('common.copyFailed'), 'error');
    }
  };

  return (
    <Button type="button" variant={variant} size={size} onClick={() => void handleCopy()} {...rest}>
      <Copy aria-hidden="true" />
      {children}
    </Button>
  );
}
