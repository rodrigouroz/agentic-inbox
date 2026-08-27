import { redirect } from "react-router";

export function loader() {
	return redirect("/inbox/inbox");
}

export default function LegacyInboxRedirect() {
	return null;
}
