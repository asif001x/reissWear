import Input from '../../../../components/ui/Input.jsx';
import Textarea from '../../../../components/ui/Textarea.jsx';

/** `seo.title` (≤ 70) and `seo.description` (≤ 160), registered on the caller's form. */
export default function SeoFields({ register, errors, disabled, titlePlaceholder }) {
  return (
    <fieldset className="space-y-4">
      <legend className="text-sm font-semibold text-slate-900">Search engines</legend>
      <Input
        label="SEO title"
        maxLength={70}
        disabled={disabled}
        placeholder={titlePlaceholder}
        hint="Up to 70 characters. Leave empty to use the name."
        error={errors?.seo?.title?.message}
        {...register('seo.title')}
      />
      <Textarea
        label="SEO description"
        rows={2}
        maxLength={160}
        disabled={disabled}
        hint="Up to 160 characters, shown under the title in search results."
        error={errors?.seo?.description?.message}
        {...register('seo.description')}
      />
    </fieldset>
  );
}
