import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { seo } from '@shop/shared/schemas/catalogue';
import Button from '../../../../components/ui/Button.jsx';
import SeoFields from '../components/SeoFields.jsx';
import { apiResolver } from '../forms.js';

const schema = z.strictObject({ seo });
const toBody = (values) => ({
  seo: { title: values.seo?.title ?? '', description: values.seo?.description ?? '' },
});

/** SEO tab: title and description for search engines. */
export default function ProductSeoForm({ product, onSubmit, isLoading, readOnly }) {
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm({
    resolver: apiResolver(schema, toBody),
    defaultValues: { seo: product.seo },
  });
  return (
    <form noValidate onSubmit={handleSubmit(onSubmit)} className="space-y-6">
      <SeoFields
        register={register}
        errors={errors}
        disabled={readOnly || isLoading}
        titlePlaceholder={product.name}
      />
      <div className="rounded-md border border-slate-200 bg-slate-50 p-4 text-sm">
        <p className="text-xs font-medium tracking-wide text-slate-500 uppercase">Preview</p>
        <p className="mt-1 font-medium text-brand-800">{product.seo.title || product.name}</p>
        <p className="text-xs text-green-800">/products/{product.slug}</p>
        <p className="text-slate-600">
          {product.seo.description || product.shortDescription || 'No description yet.'}
        </p>
      </div>
      {!readOnly && (
        <div className="flex justify-end border-t border-slate-200 pt-4">
          <Button type="submit" loading={isLoading}>
            Save SEO
          </Button>
        </div>
      )}
    </form>
  );
}
