import { getSocialLinks } from "../data/socialLinks";
import "./FooterSocial.css";

function SocialTile({ id, label, Icon, href }) {
  const className = `footer-social__link footer-social__link--${id}`;

  if (href) {
    return (
      <a
        className={className}
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={label}
        data-testid={`social-${id}`}
        data-social-state="live"
      >
        <Icon aria-hidden="true" className="footer-social__icon" size={20} />
      </a>
    );
  }

  const network = label.replace(/^Follow SHOES on /i, "");

  return (
    <span
      className={`${className} footer-social__link--soon`}
      tabIndex={0}
      role="img"
      aria-label={`${network} (coming soon)`}
      data-testid={`social-${id}`}
      data-social-state="soon"
    >
      <Icon aria-hidden="true" className="footer-social__icon" size={20} />
      <span className="footer-social__tooltip" role="tooltip">
        Coming soon
      </span>
    </span>
  );
}

export default function FooterSocial() {
  const links = getSocialLinks();

  return (
    <section className="footer-social" aria-labelledby="footer-follow-title">
      <h5 id="footer-follow-title" className="footer-social__title">
        Follow Us
      </h5>
      <ul className="footer-social__list">
        {links.map((item) => (
          <li key={item.id}>
            <SocialTile {...item} />
          </li>
        ))}
      </ul>
    </section>
  );
}