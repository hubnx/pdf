import { FeedbackForm, renderFeedbackForm } from "@hubnx/web-parts/feedback-form";
import { productName } from "../product.ts";

const holder = document.querySelector<HTMLElement>('[data-feedback="form"]')!;
const done = document.querySelector<HTMLElement>('[data-feedback="done"]')!;

holder.innerHTML = renderFeedbackForm("feedback");
new FeedbackForm(holder, {
  app: { key: "pdf", name: productName, support: "pdf@hubnx.com" },
  about: () => productName,
  picture: async () => undefined,
  busy: sending => {
    for (const control of holder.querySelectorAll("textarea, input, button[type=button]")) {
      control.toggleAttribute("disabled", sending);
    }
  },
  sent: () => {
    holder.hidden = true;
    done.hidden = false;
    done.querySelector("h2")!.focus();
  },
});
