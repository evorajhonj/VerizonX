import { Toaster as Sonner, type ToasterProps } from "sonner"

function Toaster({ ...props }: ToasterProps) {
  return (
    <Sonner
      className="toaster group"
      toastOptions={{
        classNames: {
          toast:
            "group toast bg-popover text-popover-foreground border border-border shadow-lg rounded-lg font-sans",
          description: "text-muted-foreground text-xs",
          actionButton:
            "bg-primary text-primary-foreground text-xs font-medium rounded-md",
          cancelButton:
            "bg-muted text-muted-foreground text-xs font-medium rounded-md",
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
