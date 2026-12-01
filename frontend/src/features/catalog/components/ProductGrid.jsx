import Skeleton from '../../../components/ui/Skeleton.jsx';
import { cn } from '../../../lib/cn.js';
import ProductCard from './ProductCard.jsx';

const GRID = 'grid grid-cols-2 gap-x-4 gap-y-10 sm:gap-x-6 lg:grid-cols-4';

export function ProductGrid({ products, className }) {
  return (
    <ul className={cn(GRID, className)}>
      {products.map((product) => (
        <li key={product.slug}>
          <ProductCard product={product} />
        </li>
      ))}
    </ul>
  );
}

export function ProductGridSkeleton({ count = 4, className, label = 'Loading products…' }) {
  return (
    <div role="status" className={cn(GRID, className)}>
      <span className="sr-only">{label}</span>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="space-y-3">
          <Skeleton className="aspect-[8/9] w-full" />
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-4 w-1/4" />
        </div>
      ))}
    </div>
  );
}
