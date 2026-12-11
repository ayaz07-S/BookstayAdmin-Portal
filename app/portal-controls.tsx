import type { ReactNode } from "react";
import type { Property } from "../lib/portal-model";
import { testLoginEnabled } from "../lib/test-login";
import { mutate } from "./actions";

export function Form({ task, property, children, className = "fields" }: { task: string; property?: string; children: ReactNode; className?: string }) {
  if (testLoginEnabled()) return <fieldset disabled className={className}>{children}</fieldset>;
  return <form action={mutate} className={className}>
    <input type="hidden" name="task" value={task} />
    {property && <input type="hidden" name="property" value={property} />}{children}
  </form>;
}

export function PropertyStatus({ property }: { property: Property }) {
  return <span className={"status" + (property.published ? "" : " pending")}>{property.published ? "Published" : "Draft"}</span>;
}

export function PropertySelect({ properties, current, all }: { properties: Property[]; current?: string; all?: boolean }) {
  return <select name="property" defaultValue={current ?? ""} required={!all}>
    <option value="">{all ? "All properties" : "Choose a property"}</option>
    {properties.map(p => <option value={p.id} key={p.id}>{p.name}</option>)}
  </select>;
}
