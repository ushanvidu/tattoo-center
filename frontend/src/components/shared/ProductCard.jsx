import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useStore } from '../../context/StoreContext';
import { fmt, waLink, SHOW_PRICES } from '../../data/data';
import { TONE, CATEGORIES } from '../../data/data';
import Icons from './Icons';
import Stars from './Stars';

function ProductMedia({ product, style }) {
  // A photo whose file is gone (e.g. lost from the server's disk) shows the
  // placeholder art instead of a broken-image icon.
  const [failedSrc, setFailedSrc] = useState(null);
  if (product.thumbnail && failedSrc !== product.thumbnail) {
    return (
      <div className="pmedia" style={style}>
        <img src={product.thumbnail} alt={product.name} onError={() => setFailedSrc(product.thumbnail)} />
      </div>
    );
  }
  const tone = TONE[product.cat] || '#1a1a21';
  const catDef = CATEGORIES.find(c => c.id === product.cat);
  const Icon = Icons[catDef?.icon] || Icons.grid;
  return (
    <div className="media-ph" style={{ background: `radial-gradient(120% 100% at 30% 15%, ${tone}, #0a0a0d 80%)`, ...style }}>
      <Icon />
    </div>
  );
}

export { ProductMedia };

export default function ProductCard({ product, onPreview }) {
  const s = useStore();
  const fav = s.wishlist.includes(product.id || product._id);
  const id  = product.id || product._id;

  const tagEl = (t) =>
    t === 'bestseller' ? <span key={t} className="tag tag-best">Best Seller</span> :
    t === 'new'        ? <span key={t} className="tag tag-new">New</span> :
    t === 'artist'     ? <span key={t} className="tag tag-artist">Artist Pick</span> : null;

  return (
    <div className="pcard">
      <div className="pcard-media">
        <div className="pcard-tags">{(product.tags || []).map(tagEl)}</div>
        <button
          className={`pcard-fav ${fav ? 'on' : ''}`}
          onClick={e => { e.stopPropagation(); s.toggleWish(id); }}
          aria-label="Save"
        >
          <Icons.heart />
        </button>
        <Link to={`/product/${id}`} style={{ display: 'block' }}>
          <ProductMedia product={product} />
        </Link>
        <div className="pcard-quick">
          <button className="btn btn-solid btn-sm" style={{ flex: 1 }}
            onClick={e => { e.stopPropagation(); onPreview && onPreview(product); }}>
            <Icons.eye /> Quick View
          </button>
        </div>
      </div>
      <div className="pcard-body">
        <div className="flex ac jb">
          <span className="pcard-cat">{product.sub}</span>
          <Stars value={product.rating} />
        </div>
        <Link to={`/product/${id}`} className="pcard-name" style={{ textDecoration: 'none', color: 'inherit', display: 'block' }}>
          {product.name}
        </Link>
        <div className="pcard-hl">{product.highlight}</div>
        <div className="pcard-foot" style={SHOW_PRICES ? undefined : { justifyContent: 'flex-end' }}>
          {SHOW_PRICES && (
            <div className="price">
              {fmt(product.price)}
              {product.old && <s>{fmt(product.old)}</s>}
            </div>
          )}
          <div className="pcard-btns">
            <a
              className="mini-btn wa"
              href={waLink(SHOW_PRICES
                ? `Hi Tattoo Center, I'd like to order: ${product.name} (${fmt(product.price)}).`
                : `Hi Tattoo Center, I'd like to order: ${product.name}. Please share the price.`)}
              target="_blank" rel="noreferrer"
              onClick={e => e.stopPropagation()}
              aria-label="Order on WhatsApp"
            >
              <Icons.wa />
            </a>
            <button className="mini-btn add" onClick={e => { e.stopPropagation(); s.addToCart(product); }} aria-label="Add to cart">
              <Icons.plus />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
