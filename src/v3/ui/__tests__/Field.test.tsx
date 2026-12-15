/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { Select, Stepper, TextArea, TextField } from '../Field';

describe('Field labels', () => {
  it('links the label to a control that brings its own id', () => {
    render(
      <>
        <TextField id="title" label="Title" error="Enter a title." />
        <TextArea id="note" label="Team note" />
        <Select id="campus" label="Campus">
          <option>Manila</option>
        </Select>
      </>,
    );
    const title = screen.getByRole('textbox', { name: 'Title' });
    expect(title).toHaveAttribute('id', 'title');
    expect(title).toHaveAccessibleDescription('Enter a title.');
    expect(screen.getByRole('textbox', { name: 'Team note' })).toHaveAttribute('id', 'note');
    expect(screen.getByRole('combobox', { name: 'Campus' })).toHaveAttribute('id', 'campus');
  });
});

function StepperHarness({ initial = 15, min = 5, step = 1, onChange = jest.fn() }) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <Stepper
        label="Duration"
        value={value}
        min={min}
        step={step}
        onChange={(next) => {
          onChange(next);
          setValue(next);
        }}
      />
      <output>{value}</output>
    </>
  );
}

describe('Stepper direct entry', () => {
  it('lets the field be cleared and retyped, committing on blur', () => {
    const onChange = jest.fn();
    render(<StepperHarness onChange={onChange} />);
    const input = screen.getByRole('textbox', { name: 'Duration' });
    fireEvent.change(input, { target: { value: '' } });
    expect(input).toHaveValue('');
    fireEvent.change(input, { target: { value: '1' } });
    expect(input).toHaveValue('1');
    fireEvent.change(input, { target: { value: '10' } });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.blur(input);
    expect(onChange).toHaveBeenCalledWith(10);
    expect(input).toHaveValue('10');
  });

  it('clamps to min on Enter and restores the last value for non-numbers', () => {
    const onChange = jest.fn();
    render(<StepperHarness onChange={onChange} />);
    const input = screen.getByRole('textbox', { name: 'Duration' });
    fireEvent.change(input, { target: { value: '2' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onChange).toHaveBeenLastCalledWith(5);
    fireEvent.change(input, { target: { value: '12abc' } });
    fireEvent.blur(input);
    expect(input).toHaveValue('5');
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('Enter commits without triggering an implicit form submit', () => {
    const onSubmit = jest.fn();
    const onChange = jest.fn();
    render(
      <form onSubmit={onSubmit}>
        <StepperHarness onChange={onChange} />
      </form>,
    );
    const input = screen.getByRole('textbox', { name: 'Duration' });
    fireEvent.change(input, { target: { value: '30' } });
    const notPrevented = fireEvent.keyDown(input, { key: 'Enter' });
    expect(notPrevented).toBe(false);
    expect(onChange).toHaveBeenCalledWith(30);
  });

  it('steps down to min even when the last step is partial', () => {
    render(<StepperHarness initial={3} min={0} step={5} />);
    const decrease = screen.getByRole('button', { name: 'Decrease duration' });
    expect(decrease).toBeEnabled();
    fireEvent.click(decrease);
    expect(screen.getByRole('textbox', { name: 'Duration' })).toHaveValue('0');
    expect(decrease).toBeDisabled();
  });
});
