import {
  Check,
  Copy,
  KeyRound,
} from "lucide-react";
import { useState } from "react";
import { Modal } from "../../components/common/Modal";
import { InlineMessage } from "../../components/common/Feedback";

export function ApiKeyModal({ apiKey, onClose }: { apiKey: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    await navigator.clipboard.writeText(apiKey);
    setCopied(true);
  }
  return (
    <Modal title="Save your API key" onClose={onClose} size="medium">
      <div className="key-hero"><KeyRound size={26} /><div><strong>This key is shown only once</strong><span>It authenticates requests for your new account.</span></div></div>
      <div className="secret-box"><code>{apiKey}</code><button className="icon-button" onClick={copy} aria-label="Copy API key">{copied ? <Check size={18} /> : <Copy size={18} />}</button></div>
      <InlineMessage tone="warning">Do not share production API keys. The backend stores only a cryptographic hash, so this raw value cannot be recovered later.</InlineMessage>
      <button className="button button-primary button-wide" onClick={onClose}>I saved the key</button>
    </Modal>
  );
}
