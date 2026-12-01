import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import RichText from './RichText.jsx';

describe('RichText', () => {
  it('shows bold text and bullet lists, and never renders HTML', () => {
    render(
      <RichText
        text={
          'Intro <b>not html</b>\n\n- **Fine Fabric** – soft\n- **Stand Collar** – warm\n\n<img src=x onerror=alert(1)>'
        }
      />,
    );
    expect(screen.getByText('Intro <b>not html</b>')).toBeInTheDocument();
    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(within(items[0]).getByText('Fine Fabric').tagName).toBe('STRONG');
    expect(items[0]).toHaveTextContent('Fine Fabric – soft');
    expect(screen.getByText('<img src=x onerror=alert(1)>')).toBeInTheDocument();
    expect(document.querySelector('img')).toBeNull();
  });
});
