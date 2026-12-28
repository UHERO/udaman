"use client";

import { useState } from "react";
import { Bell, BellRing } from "lucide-react";
import { toast } from "sonner";

import { updateNotificationSettings } from "@/actions/bill-tracker";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import type { NotificationSettings as Settings } from "@/core/bill-tracker/types";
import { toastActionError, unwrapAction } from "@/lib/action-result";

/** The signed-in user's opt-in for the morning SMS digest. */
export function NotificationSettings({ initial }: { initial: Settings }) {
  const [saved, setSaved] = useState(initial);
  const [open, setOpen] = useState(false);
  const [phone, setPhone] = useState(initial.phone);
  const [smsEnabled, setSmsEnabled] = useState(initial.smsEnabled);
  const [saving, setSaving] = useState(false);

  const onOpenChange = (next: boolean) => {
    if (next) {
      setPhone(saved.phone);
      setSmsEnabled(saved.smsEnabled);
    }
    setOpen(next);
  };

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (phone === saved.phone && smsEnabled === saved.smsEnabled) {
      setOpen(false);
      return;
    }
    setSaving(true);
    try {
      const res = unwrapAction(
        await updateNotificationSettings({ phone, smsEnabled }),
      );
      setSaved(res.settings);
      setOpen(false);
      toast.success(
        res.settings.smsEnabled
          ? `Text alerts on for ${res.settings.phone}`
          : "Text alerts off",
      );
    } catch (err) {
      toastActionError(err, "Failed to save notification settings");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="cursor-pointer">
          {saved.smsEnabled ? (
            <BellRing className="size-4" />
          ) : (
            <Bell className="size-4" />
          )}
          {saved.smsEnabled ? "Text alerts on" : "Text alerts"}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md [&_[data-slot=dialog-close]]:cursor-pointer">
        <form onSubmit={save} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Text alerts</DialogTitle>
            <DialogDescription>
              Get a text at 7:30 AM whenever a tracked bill is introduced or
              changes status. No text on days with no changes.
            </DialogDescription>
          </DialogHeader>

          <div className="flex items-center justify-between rounded-lg border p-4">
            <div className="space-y-0.5">
              <Label htmlFor="sms-enabled" className="cursor-pointer">
                SMS digest
              </Label>
              <p className="text-muted-foreground text-xs">
                Standard message rates may apply.
              </p>
            </div>
            <Switch
              id="sms-enabled"
              className="cursor-pointer"
              checked={smsEnabled}
              onCheckedChange={setSmsEnabled}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="sms-phone">Mobile number</Label>
            <Input
              id="sms-phone"
              type="tel"
              autoComplete="tel"
              placeholder="808-555-1234"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              required={smsEnabled}
            />
          </div>

          <DialogFooter>
            <Button type="submit" disabled={saving} className="cursor-pointer">
              {saving ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
