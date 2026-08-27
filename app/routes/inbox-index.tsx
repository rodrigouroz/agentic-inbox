import { redirect } from "react-router";

export function loader() {
	return redirect("/inbox/inbox");
}

export default function InboxIndexRoute() {
	return null;
}
