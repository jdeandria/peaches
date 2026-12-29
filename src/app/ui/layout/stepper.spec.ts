import { TestBed } from '@angular/core/testing';

import { stepped, Stepper } from './stepper';

describe('stepped', () => {
  it('moves to the next multiple of the step, whatever it started on', () => {
    expect(stepped(5, 1, 1)).toBe(6);
    expect(stepped(100, 2.5, 1)).toBe(102.5);
    expect(stepped(101, 2.5, 1)).toBe(102.5);
    expect(stepped(101, 2.5, -1)).toBe(100);
    expect(stepped(100, 2.5, -1)).toBe(97.5);
    expect(stepped(0.3, 0.1, 1)).toBe(0.4);
  });
});

describe('Stepper', () => {
  async function render(inputs: Record<string, unknown>) {
    const f = TestBed.createComponent(Stepper);
    for (const [key, value] of Object.entries(inputs)) f.componentRef.setInput(key, value);
    const changes: number[] = [];
    f.componentInstance.valueChange.subscribe((v) => {
      changes.push(v);
      f.componentRef.setInput('value', v);
    });
    await f.whenStable();
    const el: HTMLElement = f.nativeElement;
    const [minus, plus] = Array.from(el.querySelectorAll('button'));
    return { f, el, changes, minus, plus, field: el.querySelector('input')! };
  }

  it('steps with − and +, within its range, and names what each does', async () => {
    const s = await render({ label: 'Weight', unit: 'kg', value: 2.5, step: 2.5, max: 5 });
    expect(s.el.getAttribute('role')).toBe('group');
    expect(s.field.getAttribute('aria-label')).toBe('Weight in kg');
    expect(s.minus.getAttribute('aria-label')).toBe('Less weight');
    expect(s.plus.getAttribute('aria-label')).toBe('More weight');
    s.plus.click();
    await s.f.whenStable();
    expect(s.field.value).toBe('5');
    expect(s.plus.disabled).toBe(true);
    s.minus.click();
    s.minus.click();
    await s.f.whenStable();
    expect(s.changes).toEqual([5, 2.5, 0]);
    expect(s.minus.disabled).toBe(true);
  });

  it('takes a typed number, held to its range; anything else is put back', async () => {
    const s = await render({ label: 'Reps', value: 8, min: 1, max: 20 });
    const type = async (text: string) => {
      s.field.value = text;
      s.field.dispatchEvent(new Event('change'));
      await s.f.whenStable();
    };
    await type('12');
    await type('500');
    await type('lots');
    expect(s.changes).toEqual([12, 20]);
    expect(s.field.value).toBe('20');
  });
});
