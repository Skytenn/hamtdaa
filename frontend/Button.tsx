import { cva, type VariantProps } from "class-variance-authority";
import { clsx } from "clsx";
import { twMerge } from "tailwind-merge";
import type { ComponentProps } from "react";
// shadcn/ui Button adapted to the app's theme tokens.
const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 rounded-xl font-semibold min-h-12 px-4 disabled:opacity-50",
  {
    variants: {
      variant: {
        default: "primary",
        secondary: "secondary",
        destructive: "danger",
      },
    },
    defaultVariants: { variant: "default" },
  },
);
export function Button({
  className,
  variant,
  ...props
}: ComponentProps<"button"> & VariantProps<typeof buttonVariants>) {
  return (
    <button
      className={twMerge(clsx(buttonVariants({ variant }), className))}
      {...props}
    />
  );
}
