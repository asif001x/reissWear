import { Link } from 'react-router';
import Icon from '../../../components/ui/Icon.jsx';
import ShopImage from '../../../components/ui/ShopImage.jsx';

/** Category links with their image (public categories from GET /categories/tree). */
export default function CategoryTiles({ categories }) {
  return (
    <ul className="grid grid-cols-2 gap-4 sm:gap-6 lg:grid-cols-5">
      {categories.map((category) => (
        <li key={category.slug}>
          <Link to={`/c/${category.slug}`} className="group block">
            <div className="aspect-4/5 overflow-hidden bg-canvas">
              {category.image && (
                <ShopImage
                  src={category.image.url}
                  sizes="(min-width: 1024px) 25vw, 50vw"
                  maxWidth={1200}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  className="size-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.04]"
                />
              )}
            </div>
            <p className="mt-3 flex items-center justify-between text-sm font-medium text-stone-900">
              {category.name}
              <Icon
                name="arrowRight"
                className="size-4 text-stone-400 transition group-hover:translate-x-0.5 group-hover:text-stone-900"
              />
            </p>
          </Link>
        </li>
      ))}
    </ul>
  );
}
